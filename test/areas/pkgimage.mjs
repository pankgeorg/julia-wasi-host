// This file is a part of Julia. License is MIT: https://julialang.org/license

// Package images written and loaded in the guest (guest-pkgimage-*), on the installed compiler
// command (JIT_INSTALL) and its build (JIT_BUILD64).

const needs = ['jit-install', 'jit-build'];
const check = (name, dir, rest = {}) => ({
  name, widths: ['64'], needs, timeout: 3600,
  sh: `"$TESTS/guest-pkgimage-${dir}/check.sh" "$JIT_INSTALL" "${'$'}{JIT_BUILD64}" "$WORK/out"`, ...rest,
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
];
