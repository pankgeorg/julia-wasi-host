# Running one check

Run `./check NAME [arguments...]` from the checkout. `./check list` shows
this index followed by the files, including supporting inputs. Select a
driver by repository-relative path to pass its own arguments unchanged.
Use absolute paths for directories. Set NODE to a JSPI-enabled Node 24,
JULIA_SOURCE to the matching Julia checkout, INSTALL to the prefix,
BUILD to its build directory and WORK to a scratch directory as needed.

| Area | NAME and arguments | Inputs |
| --- | --- | --- |
| ABI and Node image inputs | contract | JULIA_SOURCE, optionally INSTALL |
| Platform-independent imports | portable | Node |
| Node and browser file ownership | test/unit/ownership.mjs 64 | Node, or use 32 |
| Pipes | test/unit/zero-length-pipe.mjs | Node |
| Split data | test/unit/split-image.mjs | JULIA_SOURCE, Python 3 |
| libuv timer | fixture/uv-loop | BUILD, WORK |
| Files, paths, signals, spawn | group/paths | JULIA_SOURCE, WORK, RUNTIME_BUILD64, or WIDTH=32 and RUNTIME_BUILD32 |
| Terminal | repl | INSTALL, Python 3, Unix PTY |
| Package manager | pkg --project=/path/to/project | INSTALL |
| Julia runtime, GC, compiler | test/guest-jit-worlds/check-jit-worlds.sh 64 eh | See driver header and guest-jit-image.sh |
| Numerical runtime | test/julia/lapack-empty-workspace.jl | INSTALL |
| Package-image wire format | test/unit/pkgimage-format.mjs | Node |
| Builder inputs and service index | test/unit/package-inputs.mjs | Node |
| Code installation | test/unit/code-install.mjs 64 | Node, or use 32 |
| Builder and replay | pkgimage-builder/check.mjs | See pkgimage-builder/README.md |
| Service and fetch | pkgimage-service/check.mjs | See pkgimage-service/README.md |
| Browser DNS | test/unit/dns.mjs | Node |
| Browser REPL | web/repl-interrupt worker | JULIA_SOURCE, BROWSER, INSTALL, WORK |
| Browser storage | web/persist-store worker | JULIA_SOURCE, BROWSER, WORK |

For a browser case pass its JSON filename or `web/NAME`, then `worker` or
`page`. Set INSTALLED_WEB_HOST=1 to serve the installed modules. Use
`group/fs`, `group/spawn-fds`, `group/signals` or another selection
listed in test/run-checks.sh for fixtures requiring specialised drivers.
Use `fixture/NAME` for standalone C fixtures accepting the timer driver.
Other C, C++, IR, package and data files are inputs to their directory's
driver or the Julia CLI make targets. For example, test/core/gc-ceiling.c
is exercised by `make -C "$BUILD/cli" check-wasm-gc-ceiling`.

For `contract`, set WASI_LIBUV_HEADER to the fetched libuv source's
`src/unix/wasi-host.h` to compare its operation numbers too. When using
a Julia build for fixture drivers, set WASI_HOST_DIR to this checkout
in that build's Make.user or on the make command line. The selected
fixtures and the JavaScript drivers must come from the same revision.
