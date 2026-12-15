// This file is a part of Julia. License is MIT: https://julialang.org/license

// The host's modules under Node, without a Julia build.

const node = (script, ...args) => (t) => [t.node, `${t.tests}/unit/${script}`, ...args];

export default [
  { name: 'contract', needs: ['source'], cmd: node('contract.mjs'), expect: { lines: ['WASI host contract 1 ok'] } },
  { name: 'portable modules', cmd: (t) => [t.node, '--experimental-vm-modules', '--no-warnings', `${t.tests}/unit/portable.mjs`, t.root],
    expect: { okCount: 2 } },
  { name: 'split image', needs: ['source', 'python'], timeout: 60, cmd: node('split-image.mjs'),
    expect: { lines: ['split image checks passed for wasm32 and wasm64'] } },
  { name: 'zero-length pipe writes', cmd: node('zero-length-pipe.mjs') },
  { name: 'host reads and writes', cmd: node('host-io.mjs'), expect: { okCount: 17 } },
  { name: 'browser directory watches', cmd: node('web-directory-watch.mjs') },
  { name: 'packaged files share their part until they change', cmd: node('packaged-files.mjs'), expect: { okCount: 9 } },
  { name: 'ownership round trip 32', cmd: node('ownership.mjs', '32'), expect: { okCount: 2 } },
  { name: 'ownership round trip 64', cmd: node('ownership.mjs', '64'), expect: { okCount: 2 } },
  { name: 'code installation 32', cmd: node('code-install.mjs', '32'),
    expect: { count: [[/status=/, 10]], lines: ['host shape valid install status=0'] } },
  { name: 'code installation 64', cmd: node('code-install.mjs', '64'),
    expect: { count: [[/status=/, 10]], lines: ['host shape valid install status=0'] } },
  { name: 'package-image format', cmd: node('pkgimage-format.mjs'), expect: { has: [/^wasm32: 2 chunks/m, /^wasm64: 2 chunks/m] } },
  { name: 'package inputs and service index', cmd: node('package-inputs.mjs'),
    expect: { lines: ['package sources, recipe, service and client agree'] } },
  { name: 'browser DNS', cmd: node('dns.mjs'), expect: { okCount: 42, lines: ['dns check: ok'] } },
  { name: 'browser loopback', cmd: node('loopback.mjs'), expect: { okCount: 85, lines: ['loopback check: ok'], lacks: [/^FAIL/m] } },
  { name: 'the runner ends its commands when signalled', cmd: node('runner-signals.mjs'), expect: { okCount: 2 } },
  { name: 'browser cases expand', cmd: node('web-cases.mjs'), expect: { lacks: [/^not ok/m] } },
];
