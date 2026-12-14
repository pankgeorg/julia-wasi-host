// This file is a part of Julia. License is MIT: https://julialang.org/license

// The wasm passes alone on IR, and images of the IR-only producer (PRODUCER64).

const producer = (name, script, rest = {}) => ({
  name, widths: ['64'], needs: ['source', 'producer'], timeout: 3600,
  sh: `"$TESTS/${script}" "$PRODUCER" "$WORK/out"`, env: (t) => ({ PRODUCER: t.producer }), ...rest,
});

export default [
  { name: 'bfloat lowering', needs: ['source', 'hostcxx'], timeout: 600,
    env: () => ({ LLVM_CONFIG: `${process.env.WASI_TOOLCHAIN_BINDIR}/llvm-config` }),
    sh: '"$TESTS/bfloat/check.sh" "$WORK/out"' },
  producer('polls of compiled loops', 'loop-poll/check.sh'),
  producer('foreign calls with static parameters', 'ffi-sparams/check.sh'),
  producer('method bodies over the engine limit', 'image-body-limit/check.sh'),
];
