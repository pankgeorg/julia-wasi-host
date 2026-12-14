// This file is a part of Julia. License is MIT: https://julialang.org/license

// Code compiled at run time in the guest: the guest-jit-* drivers at each width, on a
// runtime-codegen build (JIT_BUILDw) and its IR-only image producer (PRODUCERw), and the
// precompile checks on installed commands.

const jitEnv = (t) => ({
  WASI_JULIA_INPUTS: t.jitBuild, WASI_JULIA_PRODUCER: t.producer, WASI_JULIA_LEAN_INPUTS: t.build,
  WASI_BASELINE_HEADERS: `${t.source}/src`, WASI_JIT_OUTPUT: `${t.work}/out`, WASI_NODE: t.node,
});
const driver = (name, script, rest = {}) => ({
  name, widths: true, needs: ['source', 'jit-build', 'build'], timeout: 3600, env: jitEnv,
  sh: `"$TESTS/${script}" "$W"`, ...rest,
});

export default [
  driver('run-time code: linking and installation', 'guest-jit-link/check-jit-link.sh'),
  driver('run-time code: tiers', 'guest-jit-tier/check-jit-tier.sh'),
  driver('run-time code: worlds, exceptions and backtraces', 'guest-jit-worlds/check-jit-worlds.sh'),
  driver('run-time code: foreign calls and callbacks', 'guest-jit-ffi/check-jit-ffi.sh'),
  driver('run-time code: the compiler command on a full image', 'guest-jit-repl/check-jit-repl.sh', { slow: true, timeout: 7200 }),
  { name: 'run-time code: generated methods and older worlds on the installed compiler command', needs: ['jit-install'],
    timeout: 900, env: (t) => ({ JULIA_DEPOT_PATH: `${t.work}/depot`, JULIA_LOAD_PATH: '@:@stdlib' }),
    sh: '"$JIT_INSTALL/bin/julia" --startup-file=no --history-file=no "$TESTS/guest-jit-repl/image-tier.jl"',
    expect: { lines: ['image-tier: pass'] } },
  { name: 'package caches without native code on the compiler command', needs: ['jit-install', 'install'], timeout: 3600,
    sh: 'WASI_JIT_OUTPUT="$WORK/out" "$TESTS/guest-jit-precompile/check-jit-precompile.sh" "$JIT_INSTALL" "$INSTALL"' },
  { name: 'package caches under the default options', needs: ['jit-install', 'install'], timeout: 3600,
    sh: '"$TESTS/guest-jit-precompile/check-default.sh" "$INSTALL" "$JIT_INSTALL"' },
];
