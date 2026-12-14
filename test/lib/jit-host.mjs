// This file is a part of Julia. License is MIT: https://julialang.org/license

// Runs a run-time compiler fixture (test/guest-jit-*); the host installs the code the guest
// compiles.
//   node jit-host.mjs [--dir=GUEST=HOST]... [--action=EXPORT] [--armed=EXPORT] [--hook=EXPORT]
//                     [--installs[=EXCEPT,...]] WASM MODE ARGS...
// --dir preopens HOST at GUEST (the guest's working directory is / then, and the host's
// otherwise). Before each installation, the --action export says what to do: 0 install,
// 1 refuse the module, 2 interrupt the guest and install; the --hook export must return 0.
// The host interrupts the guest once for each new nonzero value of the --armed export.
// --installs requires at least one installation, unless MODE starts with an EXCEPT.
// BOOT_COMPILE is the --compile value the guest starts with (min), ENGINE_STACK_KIB the
// engine stack it is told about (8192; Node's own sizes are on its command line).
// JULIA_WASM_TIER_*, JULIA_WASM_COMPILE_ALL and EH_FAIL_AT reach the guest; TIER_QUIET
// keeps refused installations quiet. The last line is a JSON summary.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { instantiate } from '../../run.mjs';
import { juliaHost } from '../../julia.mjs';
import { ExitStatus } from '../../kernel.mjs';
import { CODE_INSTALL_IO, codeInstaller } from '../../code-install.mjs';

const argv = process.argv.slice(2);
const opts = { dirs: [] };
while (argv[0]?.startsWith('--')) {
  const [key, value = ''] = argv.shift().slice(2).split(/=(.*)/s);
  if (key === 'dir') {
    const [guest, host] = value.split(/=(.*)/s);
    opts.dirs.push({ guest, host });
  } else opts[key] = value;
}
const [path, mode, ...rest] = argv;
const julia = juliaHost({ fail(error) { throw error; } });
const start = performance.now();
let session;
let install;
let installs = 0;
let refused = 0;
let hookFailures = 0;
const exported = (name) => (name ? session.instance.exports[name] : undefined);
const hostExtra = { ...julia.imports };
hostExtra.io = (...args) => {
  if (args[0] !== CODE_INSTALL_IO) return session.host.imports.io(...args);
  install ??= codeInstaller(() => session.instance.exports, session.is64, {
    reportError: error => { if (!process.env.TIER_QUIET) console.error(error.message); },
    instantiate(module, imports) {
      const hook = exported(opts.hook);
      if (hook) {
        const result = hook();
        if (result !== 0) {
          ++hookFailures;
          throw new Error(`install hook reported ${result}`);
        }
      }
      const action = exported(opts.action)?.() ?? 0;
      if (action === 1) {
        ++refused;
        throw new Error('the host refused the module');
      }
      if (action === 2) session.instance.exports.interrupt();
      new WebAssembly.Instance(module, imports);
      ++installs;
    },
  });
  return install(args[1], Number(args[2]), args[3], Number(args[4]), args[5]);
};

const env = { PWD: opts.dirs.length ? '/' : process.cwd() };
for (const [k, v] of Object.entries(process.env))
  if (k.startsWith('JULIA_WASM_TIER_') || k === 'JULIA_WASM_COMPILE_ALL' || k === 'EH_FAIL_AT') env[k] = v;
const boot = process.env.BOOT_COMPILE ?? 'min';
session = instantiate(readFileSync(path), {
  args: [path, `--compile=${boot}`, '-g0', '--', mode, ...rest], env, hostExtra,
  installCode: true, processes: false, preopens: opts.dirs,
});
const { instance } = session;
const stack = Number(process.env.ENGINE_STACK_KIB ?? 8192) * 1024;
instance.exports.engine_stack(session.is64 ? BigInt(stack) : stack);
julia.attach(instance, session.module, session.moduleName);
let lastArmed = 0;
const interrupter = opts.armed && setInterval(() => {
  const armed = instance.exports[opts.armed]();
  if (armed !== 0 && armed !== lastArmed) {
    lastArmed = armed;
    instance.exports.interrupt();
  }
}, 2);
try {
  try {
    await WebAssembly.promising(instance.exports._start)();
  } catch (error) {
    if (!(error instanceof ExitStatus && error.code === 0)) throw error;
  }
  const except = opts.installs?.split(',').filter(Boolean) ?? [];
  if ('installs' in opts && !except.some((m) => mode.startsWith(m))) assert.ok(installs >= 1, 'no code was installed');
  assert.equal(hookFailures, 0, 'the install hook reported a failure');
  console.log(JSON.stringify({ mode, args: rest, boot, installs, refused, elapsed_ms: performance.now() - start }));
} finally {
  clearInterval(interrupter);
  julia.dispose();
  session.kernel.stop();
  await session.sys.drainOutput();
  session.dispose();
}
