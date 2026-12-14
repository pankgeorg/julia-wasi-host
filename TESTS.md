# Tests

One command runs every test this machine can run, and any part of them:

    ./check [--list] [--width=32|64] [--slow] [--work=DIR] [FILTER...]

`./check` is `node test/run.mjs` (Node 24 with JSPI as NODE, or first on PATH);
it uses `node:test` and no other dependency. A test runs when its name contains
a FILTER, its area is a FILTER, or its script names one (a path such as
`julia/mmap.jl` or `pkgimage-builder/check.mjs`); every test runs when no FILTER
is given, and a FILTER that selects nothing is an error. `--list` prints the
selected tests and, for those that will be skipped, what is missing. Tests at a
memory width run once per width unless `--width` selects one. `--slow` adds the
tests that take long.

Each test runs in a directory of its own, `WORK/t/N`, with its output in
`WORK/logs`. WORK is `--work=DIR`, or the WORK variable, or else a new directory
under the system's temporary directory, removed when every test passed and
printed when one did not. Some tests bind sockets by relative names in their
directory, and a socket address holds at most 107 bytes, so keep WORK under
about 80. Each command runs in a process group of its own; on
SIGINT, SIGTERM or SIGHUP the runner sends each group SIGTERM, then SIGKILL ten
seconds later, and exits; a second signal ends them at once.

    ./check --list                 # what would run, and what would be skipped
    ./check unit                   # the host modules, without a Julia build
    ./check uv-tty --width=64      # every uv-tty test at wasm64
    ./check "1 + 1 (worker)"       # one browser case
    ./check julia/spawn-fds.jl     # the test that runs this script

The inputs are environment variables; a test needs only some of them:

| Variable | What |
| --- | --- |
| JULIA_SOURCE | Julia's source tree of the build |
| BUILD32, BUILD64 | configured runtime builds without codegen (JULIACODEGEN=none) at that width; the fixtures (test/fixtures.mk) are built from them into WORK/wasm32 and WORK/wasm64 |
| INSTALL | an installed wasm64 Julia (bin/julia) |
| JIT_INSTALL | an installed wasm64 Julia with the compiler (WASM_RUNTIME_CODEGEN=1) |
| JIT_BUILD32, JIT_BUILD64, PRODUCER32, PRODUCER64 | a runtime-codegen build and its IR-only image producer, configured by its Make.user (a managed producer under `wasm-bootstrap/` takes its settings from its parent build, so a direct run needs them in a Make.user of its own) |
| WASI_JULIA_IMAGE | the image emitter (julia-image) of the producer's host build, to link the command with the producer's seed |
| BROWSER | Chromium, or Firefox if its name says so |
| LOOP64 | the wasm64 command test/loop-poll/check.sh links (its OUT/wasm64-O2-register) |
| WASI_TOOLCHAIN_BINDIR, WASI_SYSROOT32, WASI_SYSROOT64 | the WASI toolchain, for tests that compile |
| WASI_LIBUV_HEADER | libuv's src/unix/wasi-host.h, to compare its operation numbers in `contract` |
| PKGIMAGE_STORE | a package-image release store prepared for JIT_INSTALL: its release.json and catalog.json, made by pkgimage-builder/prepare.mjs and `cli.mjs catalog` as pkgimage-builder/README.md says; with /usr/bin/bwrap, for the builder and service checks |

Python 3 and a pseudo-terminal are needed by some tests. Guests run offline;
set the proxy variables to a closed port to keep them so.

## Layout

| Directory | What |
| --- | --- |
| test/areas | the tests, one module per area; test/lib/runner.mjs describes a test's fields |
| test/unit | the host's modules under Node |
| test/libuv | commands over libuv and the host interface; upstream.sh runs libuv's own tests |
| test/core | the runtime without a system image |
| test/julia | scripts on an installed command |
| test/web | browser cases (cases/*.json, expanded by cases.mjs) and the browser runner |
| test/guest-jit-*, test/guest-pkgimage-* | code compiled and package images written in the guest |
| test/bfloat, test/loop-poll, test/setjmp-values, test/ffi-sparams, test/image-body-limit | passes on IR and images of the producer |
| test/smoke | the release smoke run |
| test/lib | shared drivers and check.h |

A browser case is run alone with
`test/web/run-web-checks.sh --case CASE worker|page [N]`, which reports each of
N runs. Set INSTALLED_WEB_HOST=1 to serve the installed host modules.
The package-image builder's and service's checks (pkgimage-builder/check*.mjs,
pkgimage-service/check.mjs) are tests of the pkgimage area; their README files
say how a store is prepared and how the tools run outside the tests.
test/INVENTORY.md says where the checks of the earlier runners went.
