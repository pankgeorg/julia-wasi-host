// This file is a part of Julia. License is MIT: https://julialang.org/license

// The release smoke run (test/smoke/smoke.py): a summary of an installation's basic
// functions on Node, and in browsers when given.

export default [
  { name: 'release smoke run', slow: true, needs: ['install', 'python'], timeout: 3600,
    sh: 'python3 -B "$TESTS/smoke/smoke.py" --node "$NODE" --prefix "$INSTALL" ' +
      '${JIT_INSTALL:+--jit-prefix "$JIT_INSTALL"} --out "$WORK/out"' },
];
