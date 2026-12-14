// This file is a part of Julia. License is MIT: https://julialang.org/license

// The web host in a headless browser (BROWSER), through test/web/run-web-checks.sh, which
// supervises the browser's processes. Cases of the installed command need INSTALL; the
// fixture cases are built from BUILD32 or BUILD64.

import { join } from 'node:path';

const rwc = '"$TESTS/web/run-web-checks.sh"';
const inputs = (t) => ({
  BUNDLE: join(t.scratch, 'julia-share.tar'), JIT_BUNDLE: join(t.scratch, 'jit-share.tar'),
  FIXTURES32: join(t.scratch, 'wasm32'), FIXTURES64: join(t.scratch, 'wasm64'),
});
const out = (kase, where) => `case-${kase}-${where}-1.out`;
const log = (kase, where) => `case-${kase}-${where}-1.log`;

// A case of cases/, in a worker or the page; expect may check its output (out) and log.
const browser = (name, kase, where, { needs = ['install'], options = '', expectOut, expectLog, ...rest } = {}) => ({
  name, needs: ['browser', 'source', ...needs], timeout: 900, env: inputs,
  sh: `${rwc} --case ${kase} ${where} 1 ${options}`,
  expect: { files: { ...(expectOut ? { [out(kase, where)]: expectOut } : {}), ...(expectLog ? { [log(kase, where)]: expectLog } : {}) } },
  ...rest,
});
const both = (name, kase, opts) => ['worker', 'page'].map((where) => browser(`${name} (${where})`, kase, where, opts));
const page = (name, args, expect = {}, rest = {}) => ({
  name, needs: ['browser'], timeout: 600, sh: `${rwc} --page ${args}`, expect, ...rest,
});
const two = /^2\n*$/;

// A case of a fixture module: at 64, and with widths ['64', '32'] at 32 as well under --slow
// (run-web-checks.sh runs CASE32 and CASE64 at those widths).
const fixtureCase = (kase, fixture, { widths = ['64'] } = {}) => widths.flatMap((w) =>
  ['worker', 'page'].map((where) => ({
    ...browser(`${kase} (${where})`, kase, where, { needs: ['build'] }),
    sh: `${rwc} --case ${kase}${widths.length > 1 ? w : ''} ${where} 1 --timeout=150`,
    widths: [w], fixtures: [fixture], slow: w === '32',
  })));
const watchModes = ['', '.terminal', '.close-hup', '.close-term', '.observe-hup', '.observe-term', '.open-exit',
  '.close-before-poll', '.reopen-before-poll', '.libc-dispositions', '.callback-close'];

const probeKeys = ['"jspiSuspends": true', '"memory64": "ok"', '"exnref": true', '"tailCall": true'];

export default [
  page('engine features (page and worker)', 'probe --map=t=. --timeout=300 /t/probe.html',
    { files: { 'probe.log': { count: probeKeys.map((k) => [new RegExp(k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), 2]) } } }),
  page('engine features, cross-origin isolated', 'probe-iso --map=t=. --isolate --timeout=300 /t/probe.html',
    { files: { 'probe-iso.log': { has: ['"crossOriginIsolated": true'] } } }),
  ...both('1 + 1', 'e-1plus1', { expectOut: { exact: '2\n' } }),
  browser('1 + 1, cross-origin isolated', 'e-1plus1', 'worker', { options: '--isolate', expectOut: { check: (o) => !two.test(o) && 'not 2' } }),
  browser('a cold import from a read-only installation', 'cold-import', 'worker'),
  ...both('standard input', 'stdin', { expectOut: { check: (o) => !two.test(o) && 'not 2' } }),
  browser('a workload', 'workload', 'worker', { expectOut: { count: [[/^CHECK \S+ PASS\b/m, 12]], lines: ['CHECKS DONE'] } }),
  ...both('interrupts', 'interrupt', { expectOut: { count: [[/^InterruptException$/m, 2]] } }),
  browser('services: sockets, processes, names, files', 'services', 'worker'),
  ...both('REPL: Ctrl-D', 'repl-ctrld', { expectLog: { has: [/STEP \d+ exit expected 0: ok/] } }),
  ...both('REPL: interrupts', 'repl-interrupt', { expectLog: { has: [/STEP \d+ exit expected 0: ok/] } }),
  ...both('run-time code installation', 'jit-install', { needs: ['jit-install'] }),
  browser('run-time code refused by CSP', 'jit-install-csp', 'page', { needs: ['jit-install'] }),
  browser('run-time code installation that throws', 'jit-install-throw', 'page', { needs: ['jit-install'] }),
  page('the engine stack: a JSPI bound of at least 64 KiB, overflows end', 'stack --map=h=../.. --timeout=300 /h/test/web/stack.html',
    { files: { 'stack.log': { check: stackBounds } } }),
  browser('stack overflow', 'overflow', 'worker'),
  browser('stack overflow while a task copies its stack', 'overflow-copy-task', 'worker'),
  browser('stack overflow while the root copies its stack', 'overflow-copy-root', 'worker'),
  browser('a given engine stack', 'e-1plus1', 'worker', {
    options: '--query="case=/h/test/web/cases/e-1plus1.json&where=worker&engineStack=524288"',
    expectLog: { has: ['engine stack 524288 bytes (given)'] } }),
  { ...browser('an engine stack the runtime cannot use is refused', 'e-1plus1', 'worker', {
    options: '--query="case=/h/test/web/cases/e-1plus1.json&where=worker&engineStack=4096"',
    expectLog: { has: ['engineStack 4096: the runtime uses 65536 to 1073741824 bytes'] } }),
    expect: { status: 'any', files: { [log('e-1plus1', 'worker')]: { has: ['engineStack 4096: the runtime uses 65536 to 1073741824 bytes'] } } } },
  browser('an interrupt ends a call-free compiled loop', 'spin-compiled64', 'worker', { needs: ['loop64'] }),
  browser('compiled recursion through 96 KiB frames keeps the canary', 'stack-canary64', 'worker', { needs: ['loop64'] }),
  { ...browser('a fatal error on a task stack', 'fatal-stack-task', 'worker', {
    needs: ['build'], expectOut: { lacks: ['unexpected task return'] } }), widths: ['64'], fixtures: ['web-fatal-stack-task'] },
  ...both('persistent files, crash and offline Pkg', 'persist', {}),
  ...both('persistent store without an installation', 'persist-store', { needs: [] }),
  ...both('a read-only bundle', 'read-only-bundle', {}),
  browser('packaged store: delayed metadata, digest relay, file views', 'packaged-store', 'worker', { needs: [] }),
  { name: 'downloads through the page', needs: ['browser', 'install', 'python'], timeout: 900,
    sh: 'WORK=$(mktemp -d "${TMPDIR:-/tmp}/dl.XXXXXX") && trap \'rm -rf "$WORK"\' EXIT && bash "$TESTS/web/check-downloads.sh"' },
  ...['blob-proxy', 'ambiguous-proxy', 'non-http-proxy', 'download-origin', 'opaque-proxy'].map((c) =>
    page(`download policy: ${c}`, `policy-${c} --map=h=../.. --handler=download-policy-server.mjs --timeout=90 --query=case=${c} /h/test/web/download-policy.html`)),
  page('read-only roots', 'read-only-roots --map=h=../.. --timeout=90 /h/test/web/read-only-roots.html'),
  page('a timeout ends the browser\'s whole process tree', 'reap-timeout --map=h=../.. --timeout=8 /h/test/web/hang.html',
    { status: 124 }),
  { name: 'a runner ended by SIGINT leaves no browser', needs: ['browser'], timeout: 300, sh: `${rwc} --interrupted INT` },
  { name: 'a runner ended by SIGTERM leaves no browser', needs: ['browser'], timeout: 300, sh: `${rwc} --interrupted TERM` },
  ...fixtureCase('file-mapping', 'web-file-mapping'),
  ...fixtureCase('file-watch', 'uv-fs-event'),
  ...fixtureCase('signal-dispositions', 'web-signals'),
  ...fixtureCase('signal-dispositions.default-term', 'web-signals'),
  ...fixtureCase('signal-dispositions.default-pipe', 'web-signals'),
  ...fixtureCase('signal-self-int', 'gc-ceiling'),
  ...fixtureCase('gc-ceiling', 'gc-ceiling', { widths: ['64', '32'] }),
  ...watchModes.flatMap((m) => fixtureCase(`signal-watch${m}`, 'signal-watch', { widths: ['64', '32'] })),
].map((x) => ({ ...x, env: inputs }));

// stack.html logs one JSON record per place: the JSPI bound must be at least 64 KiB, and
// recursion must end in a stack overflow on the main and the JSPI stacks.
function stackBounds(text) {
  const records = [...text.matchAll(/\] (page|worker) (\{.*\})$/gm)].map((m) => JSON.parse(m[2]));
  if (records.length !== 2) return `${records.length} records, expected 2`;
  for (const r of records) {
    if (!(r.loaderBound?.jspi >= 65536)) return `JSPI bound ${r.loaderBound?.jspi}`;
    if (!r.main?.allOverflowed || !r.jspi?.allOverflowed) return 'a recursion did not end in a stack overflow';
  }
}
