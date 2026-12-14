// This file is a part of Julia. License is MIT: https://julialang.org/license

// The engine of test/run.mjs. A test is an object of an area's module in test/areas/:
//   name      unique; at a width, " wasm32" or " wasm64" is appended
//   needs     requirements (NEEDS below); a test whose need is missing is skipped
//   widths    true to run once per memory width, each with that width's build
//   fixtures  fixture modules it runs (test/fixtures.mk), built once per width
//   slow      run only with --slow
//   timeout   seconds (default 120)
//   sh        a bash script, or cmd: (t) => [argv...]; t is the context below, and the
//             script sees it as NODE HOST ROOT TESTS W M WORK BUILD JULIA and the
//             environment's INSTALL JIT_INSTALL JULIA_SOURCE PKGIMAGE_STORE
//   cwd, env  (t) => value; cwd defaults to t.work, a directory of its own
//   stdin     a file to read, default /dev/null
//   expect    what the run must show (check below); status 0 if not given
//   run       async (t) => undefined, instead of sh or cmd, for a test in JavaScript

import { spawn, spawnSync } from 'node:child_process';
import { accessSync, constants, existsSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const TESTS = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const ROOT = resolve(TESTS, '..');
const env = process.env;

const executable = (p) => { try { accessSync(p, constants.X_OK); return !statSync(p).isDirectory(); } catch { return false; } };
const onPath = (cmd) => (env.PATH ?? '').split(':').some((d) => d && executable(join(d, cmd)));
const buildOf = (w) => env[`BUILD${w}`] || env[`RUNTIME_BUILD${w}`];
const jitBuildOf = (w) => env[`JIT_BUILD${w}`];
const producerOf = (w) => env[`PRODUCER${w}`];
export const sysrootOf = (w) => (w && env[`WASI_SYSROOT${w}`]) || env.WASI_SYSROOT;

// Each returns undefined when met, or what is missing.
export const NEEDS = {
  source: () => (existsSync(join(env.JULIA_SOURCE ?? '', 'src/wasm-host.h')) ? undefined : 'JULIA_SOURCE, a Julia source tree'),
  build: (w) => (w && existsSync(join(buildOf(w) ?? '', 'cli/Makefile')) ? undefined : `BUILD${w}, a configured wasm${w} runtime build`),
  'jit-build': (w) => (w && existsSync(join(jitBuildOf(w) ?? '', 'cli/Makefile')) && existsSync(join(producerOf(w) ?? '', 'Make.user'))
    ? undefined : `JIT_BUILD${w} (WASM_RUNTIME_CODEGEN=1) and PRODUCER${w} (its IR-only image producer) builds`),
  install: () => (executable(join(env.INSTALL ?? '', 'bin/julia')) ? undefined : 'INSTALL, an installed wasm64 Julia'),
  'jit-install': () => (existsSync(join(env.JIT_INSTALL ?? '', 'bin/julia.wasm')) ? undefined : 'JIT_INSTALL, an installed Julia with the compiler'),
  browser: () => (env.BROWSER && executable(env.BROWSER) ? undefined : 'BROWSER, a Chromium or Firefox executable'),
  python: () => (onPath('python3') ? undefined : 'python3'),
  pty: () => (onPath('python3') && spawnSync('python3', ['-c', 'import pty, termios; pty.openpty()']).status === 0
    ? undefined : 'Python 3 that opens a pseudo-terminal'),
  toolchain: (w) => (executable(join(env.WASI_TOOLCHAIN_BINDIR ?? '', 'clang')) && existsSync(sysrootOf(w) ?? '')
    ? undefined : `WASI_TOOLCHAIN_BINDIR and WASI_SYSROOT${w ?? ''} (or WASI_SYSROOT), the WASI toolchain`),
  producer: (w) => (w && existsSync(join(producerOf(w) ?? '', 'Make.user')) ? undefined : `PRODUCER${w}, an IR-only image producer build`),
  emitter: () => (executable(env.WASI_JULIA_IMAGE ?? '') ? undefined : 'WASI_JULIA_IMAGE, the image emitter of the producer\'s host build'),
  hostcxx: () => (existsSync(join(env.WASI_TOOLCHAIN_BINDIR ?? '', 'llvm-config')) ? undefined : 'WASI_TOOLCHAIN_BINDIR with llvm-config and FileCheck'),
  loop64: () => (existsSync(join(env.LOOP64 ?? '', 'julia.wasm')) ? undefined : 'LOOP64, the loop-poll check\'s wasm64 command'),
  'pkgimage-store': () => (existsSync(join(env.PKGIMAGE_STORE ?? '', 'release.json')) && existsSync(join(env.PKGIMAGE_STORE ?? '', 'catalog.json'))
    ? undefined : 'PKGIMAGE_STORE, a package-image release store prepared for JIT_INSTALL (pkgimage-builder/README.md)'),
  bwrap: () => (executable('/usr/bin/bwrap') ? undefined : '/usr/bin/bwrap'),
  'jit-depot': () => (existsSync(env.WASI_JIT_DEPOT ?? '') ? undefined : 'WASI_JIT_DEPOT, a depot with MsgPack 1.3.1'),
};

// A test's directory is WORK/t/N, N its place in the run, short enough that the
// sockets tests bind in it fit a socket address; its log names it.
export function context(options, width, test, n = 0) {
  const work = join(options.work, 't', String(n));
  const modules = width ? join(options.work, `wasm${width}`) : undefined;
  const t = {
    node: env.NODE || process.execPath,
    host: join(ROOT, 'run.mjs'),
    root: ROOT, tests: TESTS, width, work, modules,
    build: width ? buildOf(width) && resolve(buildOf(width)) : undefined,
    jitBuild: width ? jitBuildOf(width) : undefined,
    producer: width ? producerOf(width) : undefined,
    install: env.INSTALL && resolve(env.INSTALL),
    julia: env.INSTALL && join(resolve(env.INSTALL), 'bin/julia'),
    source: env.JULIA_SOURCE && resolve(env.JULIA_SOURCE),
    mod: (name) => join(modules, name + '.wasm'),
    scratch: options.work,
  };
  return t;
}

export const slug = (s) => s.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-|-$/g, '');

// The process groups execute() started that have not closed. On SIGINT, SIGTERM or
// SIGHUP each is sent SIGTERM, so that a driver can end what it started in groups of
// its own, then SIGKILL after GRACE seconds; this process then exits 128+N. A second
// signal, or this process's exit, sends SIGKILL at once. No group outlives the runner.
const groups = new Set();
const GRACE = 10;
const signalNumbers = { SIGHUP: 1, SIGINT: 2, SIGKILL: 9, SIGPIPE: 13, SIGTERM: 15 };
const signalGroups = (sig) => { for (const g of groups) { try { process.kill(-g, sig); } catch {} } };
let owned = false, ending = false;
function own() {
  owned = true;
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => {
    const status = 128 + signalNumbers[sig];
    if (ending) { signalGroups('SIGKILL'); process.exit(status); }
    ending = true;
    process.stderr.write(`${sig}: ending ${groups.size} running command(s)\n`);
    signalGroups('SIGTERM');
    const start = Date.now();
    setInterval(() => {
      if (groups.size && Date.now() - start < GRACE * 1000) return;
      signalGroups('SIGKILL');
      process.exit(status);
    }, 100);
  });
  process.on('exit', () => signalGroups('SIGKILL'));
}

// Runs argv (or a bash script) in its own process group; the group is ended at the
// deadline. Resolves to {status, output} with stdout and stderr in arrival order.
export function execute(argv, { cwd, env: extra = {}, stdin, timeout = 120 } = {}) {
  if (!owned) own();
  return new Promise((done) => {
    const input = stdin ? openSync(stdin, 'r') : 'ignore';
    const child = spawn(argv[0], argv.slice(1), {
      cwd, env: { ...env, ...extra }, detached: true, stdio: [input, 'pipe', 'pipe'],
    });
    if (child.pid) groups.add(child.pid);
    const chunks = [];
    child.stdout.on('data', (d) => chunks.push(d));
    child.stderr.on('data', (d) => chunks.push(d));
    let timedOut = false;
    const end = (signal) => { try { process.kill(-child.pid, signal); } catch {} };
    const timer = setTimeout(() => { timedOut = true; end('SIGTERM'); setTimeout(() => end('SIGKILL'), 5000).unref(); }, timeout * 1000);
    child.on('error', (e) => chunks.push(Buffer.from(String(e))));
    // What the command left in its group would hold its output open.
    child.on('exit', () => end('SIGKILL'));
    child.on('close', (code, signal) => {
      groups.delete(child.pid);
      clearTimeout(timer);
      const output = Buffer.concat(chunks).toString('utf8');
      const status = code ?? 128 + (signal ? signalNumbers[signal] ?? 0 : 0);
      done({ status, output, timedOut });
    });
  });
}

// expect: status (default 0, 'nonzero' or 'any'), oks (at least N lines "ok ..."), okCount (exactly N),
// lines (each a whole line of the output), has / lacks (substrings or RegExps),
// count ([RegExp, N] pairs), files ({path: expect} for files under the test's
// directory, checked the same way, plus exact: TEXT), check ((output, t) => problem).
export function check(expect = {}, result, t) {
  const problems = [];
  const want = expect.status ?? 0;
  if (result.timedOut) problems.push('timed out');
  if (want === 'nonzero' ? result.status === 0 : want !== 'any' && result.status !== want) problems.push(`status ${result.status}, expected ${want}`);
  problems.push(...matches(expect, result.output, 'output', t));
  for (const [path, e] of Object.entries(expect.files ?? {})) {
    const p = join(t.work, path);
    if (!existsSync(p)) { problems.push(`no file ${path}`); continue; }
    problems.push(...matches(e, readFileSync(p, 'utf8'), path, t));
  }
  return problems;
}

function matches(e, text, what, t) {
  const problems = [];
  const lines = text.split(/\r?\n/);
  const oks = lines.filter((l) => l.startsWith('ok ')).length;
  if (e.oks !== undefined && oks < e.oks) problems.push(`${what}: ${oks} lines "ok", expected at least ${e.oks}`);
  if (e.okCount !== undefined && oks !== e.okCount) problems.push(`${what}: ${oks} lines "ok", expected ${e.okCount}`);
  if (e.exact !== undefined && text !== e.exact) problems.push(`${what}: ${JSON.stringify(text.slice(0, 200))}, expected ${JSON.stringify(e.exact)}`);
  for (const l of e.lines ?? []) if (!lines.includes(l)) problems.push(`${what}: no line ${JSON.stringify(l)}`);
  for (const m of e.has ?? []) if (!(m instanceof RegExp ? m.test(text) : text.includes(m))) problems.push(`${what}: no ${m}`);
  for (const m of e.lacks ?? []) if (m instanceof RegExp ? m.test(text) : text.includes(m)) problems.push(`${what}: has ${m}`);
  for (const [re, n] of e.count ?? []) {
    const k = (text.match(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g')) ?? []).length;
    if (k !== n) problems.push(`${what}: ${k} matches of ${re}, expected ${n}`);
  }
  if (e.check) { const p = e.check(text, t); if (p) problems.push(`${what}: ${p}`); }
  return problems;
}

export function shellEnv(t) {
  // WASI_TEST_NODE and WASI_TEST_LOADER let a module start itself again through the host.
  const e = { NODE: t.node, HOST: t.host, ROOT: t.root, TESTS: t.tests, WORK: t.work, WASI_TEST_NODE: t.node, WASI_TEST_LOADER: t.host };
  if (t.width) Object.assign(e, { W: String(t.width), M: t.modules });
  if (t.build) e.BUILD = t.build;
  if (t.julia) e.JULIA = t.julia;
  return e;
}

export async function runTest(test, t, log) {
  rmSync(t.work, { recursive: true, force: true });
  mkdirSync(t.work, { recursive: true });
  if (test.run) return test.run(t);
  const argv = test.sh !== undefined ? ['bash', '-c', test.sh] : test.cmd(t);
  const result = await execute(argv, {
    cwd: test.cwd ? test.cwd(t) : t.work,
    env: { ...shellEnv(t), ...(test.env ? test.env(t) : {}) },
    stdin: test.stdin && test.stdin(t),
    timeout: test.timeout ?? 120,
  });
  writeFileSync(log, `# in ${t.work}\n$ ${argv.join(' ')}\n${result.output}\nstatus ${result.status}\n`);
  const problems = check(test.expect, result, t);
  if (problems.length) {
    const tail = result.output.trimEnd().split('\n').slice(-40).join('\n');
    throw new Error(`${problems.join('; ')}\n--- last lines (all in ${log}):\n${tail}`);
  }
}

// Builds the fixtures at one width into WORK/wasmW; resolves to the names that failed.
export async function buildFixtures(names, width, options, log) {
  const t = context(options, width, { name: 'fixtures' });
  const make = ['make', '-j4', '-C', join(t.build, 'cli'), `WASI_FIXTURE_ARCH=wasm${width}`,
    `WASI_FIXTURE_DIR=${t.modules}`, `WASI_NODE=${t.node}`, `WASI_HOST_DIR=${ROOT}`];
  const goals = names.map((n) => 'wasm-fixture-' + n);
  const all = await execute([...make, '-k', ...goals], { timeout: 3600 });
  writeFileSync(log, all.output);
  if (all.status === 0) return [];
  const broken = [];
  for (const n of names) {
    const one = await execute([...make, 'wasm-fixture-' + n], { timeout: 1800 });
    if (one.status !== 0) broken.push(n);
  }
  return broken.length ? broken : names;
}
