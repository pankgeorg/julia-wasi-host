// This file is a part of Julia. License is MIT: https://julialang.org/license

// The runtime without a system image, at each memory width, on a build without codegen;
// several through the Julia build's own check targets.

import { sysrootOf } from '../lib/runner.mjs';

const make = (target, vars = '') => `make -s -C "$BUILD/cli" WASI_FIXTURE_ARCH="wasm$W" WASI_FIXTURE_DIR="$M" ` +
  `WASI_NODE="$NODE" WASI_HOST_DIR="$ROOT" ${vars} ${target}`;
const core = (fixture, rest) => ({ widths: true, needs: ['build', 'source'], fixtures: [fixture], ...rest });

export default [
  core('signal-exit', { name: 'signal exit', needs: ['build', 'source', 'python'], timeout: 300,
    sh: 'python3 "$TESTS/core/signal-exit.py" --cwd "$JULIA_SOURCE/base" -- "$NODE" "$HOST" "$M/signal-exit.wasm"',
    expect: { oks: 24 } }),
  core('gc-ceiling', { name: 'GC at the memory ceiling (make check-wasm-gc-ceiling)', timeout: 600,
    sh: make('check-wasm-gc-ceiling') }),
  core('sockets-core', { name: 'sockets from the runtime (make check-wasm-sockets)', timeout: 300,
    sh: make('check-wasm-sockets') }),
  { name: 'foreign calls of an image\'s code', widths: ['64'], needs: ['build', 'source', 'emitter'], fixtures: ['image-ffi'], timeout: 1800,
    // The command linked with the seed of the build's IR-only producer (wasm-fixture-image-ffi).
    sh: 'cd "$JULIA_SOURCE/base" && "$ROOT/launcher.sh" --node "$NODE" "$HOST" --dir=/ --env=JULIA_NUM_THREADS=1 ' +
      '"$M/image-ffi/julia.wasm" --compile=min "$TESTS/julia/image-ffi.jl"',
    expect: { lines: ['image FFI: dSFMT (64-bit pointers)'] } },
  ...[['cohort', 100], ['repeat', 100], ['churn', 1000], ['brk', 0]].map(([mode, n]) => core('task-memory', {
    name: `task stacks and memory: ${mode}`, timeout: 600,
    sh: `cd "$JULIA_SOURCE/base" && "$NODE" "$HOST" "$M/task-memory.wasm" ${mode} ${n}`,
    expect: { has: [/^probe warm 0 /m] } })),
  { name: 'GMP faults', widths: true, needs: ['build', 'source', 'toolchain'], timeout: 900,
    env: (t) => ({ WASI_SYSROOT: sysrootOf(t.width) }),
    sh: '"$TESTS/core/gmp-faults.sh" "$W" "$BUILD" "$WORK/out"', expect: { oks: 15 } },
  { name: 'values kept across setjmp (make check-wasm-setjmp-values)', widths: true, needs: ['build', 'source', 'hostcxx'],
    timeout: 600, sh: make('check-wasm-setjmp-values') },
  { name: 'locals bound of a linked module (make check-wasm-locals)', widths: true, needs: ['build', 'source', 'python'],
    timeout: 300, sh: make('check-wasm-locals') },
];
