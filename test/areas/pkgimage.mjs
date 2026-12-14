// This file is a part of Julia. License is MIT: https://julialang.org/license

// Package images written and loaded in the guest (guest-pkgimage-*), on the installed compiler
// command (JIT_INSTALL) and its build (JIT_BUILD64); and the offline package-image builder
// and service (pkgimage-builder, pkgimage-service) on a release store prepared for JIT_INSTALL.

const needs = ['jit-install', 'jit-build'];
const check = (name, dir, rest = {}) => ({
  name, widths: ['64'], needs, timeout: 3600,
  sh: `"$TESTS/guest-pkgimage-${dir}/check.sh" "$JIT_INSTALL" "${'$'}{JIT_BUILD64}" "$WORK/out"`, ...rest,
});

// Each runs in the README's resource limit; the store's release.json and catalog.json
// are its inputs, and its output goes under the test's directory.
const tool = (name, script, args, rest = {}) => ({
  name, needs: ['jit-install', 'pkgimage-store', 'bwrap'], timeout: 3600,
  sh: `ulimit -S -s 24576; "$NODE" "$ROOT/${script}" "$JIT_INSTALL" ${args}`, ...rest,
});

export default [
  check('package images emitted in the guest', 'emit'),
  check('package images loaded under Node', 'node'),
  check('package images across worlds', 'worlds'),
  check('package images fetched by the browser', 'fetch', { needs: [...needs, 'browser'] }),
  { ...check('package images in the browser, against the lean command', 'browser', { needs: [...needs, 'browser', 'install'] }),
    sh: '"$TESTS/guest-pkgimage-browser/check.sh" "$JIT_INSTALL" "$JIT_BUILD64" "$INSTALL" "$WORK/out"' },
  { name: 'the code-installation template of a fixed table', widths: ['64'], needs: ['jit-build'], timeout: 1800,
    sh: '"$TESTS/guest-pkgimage-emit/check-template.sh" "$JIT_BUILD64"' },
  { name: 'package-image installation control', widths: true, needs: ['source', 'toolchain'], timeout: 600,
    env: (t) => ({ CC: `${process.env.WASI_TOOLCHAIN_BINDIR}/clang`, WASI_SYSROOT: (process.env[`WASI_SYSROOT${t.width}`] || process.env.WASI_SYSROOT) }),
    sh: '"$TESTS/guest-pkgimage-install/control.sh" "$W"' },
  { ...tool('package-image builder: sandbox of its workers', 'pkgimage-builder/check-sandbox.mjs', '"$WORK/probe"'),
    needs: ['jit-install', 'bwrap'], expect: { lines: ['missing mount failed closed, scratch clean'] } },
  tool('package-image builder: recovery after a worker is lost', 'pkgimage-builder/check-recovery.mjs',
    '"$PKGIMAGE_STORE/release.json" "$WORK/recovery"', { expect: { has: ['abandoned stage removed, parent timeout clean, retry reused child'] } }),
  tool('package-image builder: recipe identity', 'pkgimage-builder/check-recipe.mjs',
    '"$PKGIMAGE_STORE/release.json" "$WORK/recipe"', { expect: { lines: ['restored recipe, two original hits'] } }),
  // The service check takes the builder check's generations, so they run as one test.
  { ...tool('package-image builder and service', '', ''), timeout: 5400,
    sh: `ulimit -S -s 24576; set -e; mkdir -p "$WORK/s1"; cp "$PKGIMAGE_STORE/release.json" "$PKGIMAGE_STORE/catalog.json" "$WORK/s1"
"$NODE" "$ROOT/pkgimage-builder/check.mjs" "$JIT_INSTALL" "$WORK/s1/release.json" "$WORK/s1/check"
"$NODE" "$ROOT/pkgimage-service/check.mjs" "$JIT_INSTALL" "$WORK/s1" "$WORK/service"`,
    expect: { has: [/^PASS \{/m], count: [[/^PASS$/m, 1]] } },
];
