# Where the earlier tests are

The tests had several runners: test/run-checks.sh (groups of checks per width),
test/web/run-web-checks.sh (the browser suite), ./check (single drivers), the
build's `make check-wasm-*` targets, and drivers run by hand. They now run from
`./check` (test/run.mjs), declared in test/areas/. Each earlier check is below
with the test that now makes its assertions; "(each width)" tests run at wasm32
and wasm64.

## run-checks.sh

| Earlier (group) | Now (area: test) | Change |
| --- | --- | --- |
| portable-module check (all) | unit: portable modules | exactly 2 lines "ok" |
| split image (all, --split-image) | unit: split image | |
| zero-length pipe (all, --zero-length-pipe) | unit: zero-length pipe writes | |
| ownership round trip, per width (all) | unit: ownership round trip 32, 64 | |
| t1-loop (all) | libuv: uv-loop (each width) | its 9 "ok" lines are counted; exit status only before. Its uv_signal case is uv-signals' first |
| t2-fs | libuv: uv-fs | 11 "ok" lines counted; exit status only before |
| t3-tty on a pty, from files, from pipes | libuv: uv-tty ... | the pty run checks the raw read and the pass line; exit status only before |
| t4-net | libuv: uv-net | 6 "ok" lines counted; exit status only before |
| t5-spawn | libuv: uv-spawn | 10 "ok" lines counted; exit status only before |
| t6-abi, 7 modes, and backpressure | libuv: uv-abi MODE, uv-abi stdout to a pipe nobody reads yet | 1 "ok" line each; exit status only before |
| t7-module: name, two modules, --module-name | libuv: uv-module: ... | |
| t8-modes with and without HOME | libuv: uv-modes ... | |
| t9-dup | libuv: uv-dup | |
| t10-paths confined, with processes | libuv: uv-paths ... | |
| t11-teardown exit, trap | libuv: uv-teardown ... | |
| t12-interrupt, 11 cases | libuv: uv-interrupt: ... | |
| t13-exepath, 2 launchers | libuv: uv-exepath: ... | |
| t14-suspend | libuv: uv-suspend ... | |
| t15-sockets | libuv: uv-sockets | |
| t16-spawn-fds, with --self-spawn (all, --spawn-fds) | libuv: uv-spawn-fds ... | |
| t17-signals, confined, head -n 1 (all, --signals) | libuv: uv-signals ... | the test's own process group replaces setsid |
| t18-output | libuv: uv-output | the two-level case; the one-level cases are uv-child-output's |
| child-output (all, --child-output) | libuv: uv-child-output | |
| pipe-relay (all, --pipe-relay) | libuv: uv-pipe-relay | |
| process-limits | libuv: uv-process-limits | |
| file mapping, exit, exit contents, exit conflict (all, --fs) | libuv: uv-file-mapping | one test, the four runs in order |
| file watch nowait (all, --fs) | libuv: uv-fs-event without waiting | |
| libuv's own tests (--libuv-tests) | libuv: libuv's own tests (--slow) | sockets under a short temporary directory |
| signal exit (--signal-exit) | core: signal exit | all 24 "ok" lines; at least 16 before |
| GMP faults (--gmp-faults) | core: GMP faults | |
| image foreign calls (--image-ffi) | core: foreign calls of an image's code (wasm64) | |
| installed Julia signal exit (--signal-exit with INSTALL) | julia: signal exit of the installed command | gains the observed SIGTERM case of signal-watch-term.jl |
| REPL Ctrl-D (--julia, --repl-eof) | julia: REPL: Ctrl-D at the prompt after a result | |
| stack checks (--stack) | julia: recursive calls and parsing on the command and task stacks | |
| 14 Julia scripts (--julia) | julia: one test per script, same names | below |
| signals.jl: signals to other processes | libuv: uv-signals (EPERM for groups and every process); julia: child processes (Base.kill of a child) | the ignored set, SIGINT, and pipelines ending at their reader (ProcessFailedException, EPIPE to a Julia writer from a native and a Julia reader) stay in julia: signals |
| spawn-fds.jl: a descriptor a child does not pass on | libuv: uv-spawn-fds | the other testsets stay in julia: child descriptors (sparse redirections from IOBuffer and CmdRedirect, PipeServer refused, socket handoff after buffered reads, File on an inherited file, the missing command's IOError, the guest environment through withenv) |
| signal-watch-term.jl | julia: signal exit of the installed command (raise, observed, SIGTERM) | |

## The browser suite (run-web-checks.sh, and the cases run alone)

| Earlier | Now (web: ...) | Change |
| --- | --- | --- |
| engine probe, isolated probe | engine features ... | |
| e1 worker, page; e1-isolated; stack-given; stack-unusable | 1 + 1 ...; a given engine stack; an engine stack the runtime cannot use is refused | |
| cold-import, stdin, workload, interrupt, services | same cases | |
| jit-install, -csp, -throw | run-time code ... | |
| repl-basic, repl-ctrld, repl-interrupt | REPL: Ctrl-D; REPL: interrupts | repl-basic removed: each of its steps is one of repl-interrupt's, which now also expects the prompt after its last result |
| stack probe, overflow, overflow-copy-task, -root, fatal-stack-task | the engine stack ...; stack overflow ...; a fatal error on a task stack | |
| spin, canary | an interrupt ends a call-free compiled loop; compiled recursion ... | |
| reap-timeout, interrupted by SIGINT and SIGTERM | a timeout ends the browser's whole process tree; a runner ended by ... | |
| WEB_EXTENDED: 19 cases at wasm64, 12 at wasm32, worker and page | the fixture cases (wasm64; wasm32 with --slow) | 12 cases kept as 32/64 pairs are one case with a width; the 11 signal-watch cases are variants of cases/signal-watch.json and the two default-disposition cases variants of cases/signal-dispositions.json (each variant expands to the same configuration and steps as the file it replaces) |
| persist, persist-store, packaged-store, read-only-bundle (run alone) | persistent ...; packaged store ...; a read-only bundle | now in the suite |
| check-downloads.sh, download-policy.html, read-only-roots.html (run by hand) | downloads through the page; download policy: ...; read-only roots | now in the suite |
| dns-check, loopback-check (inside the browser suite) | unit: browser DNS, browser loopback | run without a browser |

## Other drivers

| Earlier | Now | Change |
| --- | --- | --- |
| ./check contract | unit: contract | |
| test/package-inputs.mjs, pkgimage-format/check.mjs, guest-jit-link/host-shape.mjs | unit: package inputs ..., package-image format, code installation 32, 64 | |
| make check-wasm-gc-ceiling, check-wasm-sockets, check-wasm-setjmp-values, check-wasm-locals | core: the same targets (each width) | |
| guest-jit-{link,tier,worlds,ffi,repl} drivers | jit: run-time code: ... (each width; the full-image one with --slow) | the tier, worlds, exceptions and foreign-call fixtures share test/lib/jit-host.mjs and test/lib/jit-main.c |
| guest-jit-eh/check-jit-eh.sh | jit: run-time code: worlds, exceptions and backtraces | the script only ran the worlds driver's eh modes |
| guest-jit-precompile drivers, guest-pkgimage-* drivers | jit: package caches ...; pkgimage: ... | |
| bfloat, loop-poll, ffi-sparams, image-body-limit drivers | ir: ... | |
| smoke.sh | smoke: release smoke run (--slow) | its TCP echo, stack overflow and loopback download cases are made by julia: TCP ... (sockets.jl), recursive calls ... (stack-depth.jl) and downloads (downloads.py) on the same command |
| ten guest drivers' proxy and offline Pkg settings | test/lib/offline.sh | |
| path-bytes.c, path-spawn-watch.c (no build rule) | libuv: uv-path-bytes ..., uv-path-spawn-watch ... | built and run |
| task-memory probe and task scripts (no runner) | core: task stacks and memory: ...; julia: task stacks ..., tasks suspended deep ..., pipe writes queued from tasks | |
| check-linked-heap-header.sh, profile.jl (no runner) | julia: a package header in the linked image is refused; profiler samples ... | |

guest-jit-repl/image-tier.jl, which no check ran, is now jit: run-time code:
generated methods and older worlds on the installed compiler command.

Removed without a replacement, as no check ran them and they assert nothing a
test does not: gc-ceiling/recover.jl (no caller; core: GC ceiling keeps its
exhaustion, weak reference, finalizer and retry checks), seed-build-id.jl
(prints a value), build-signal-watch.sh (wrapped two fixture targets), t16's
SPAWN_FDS_JULIA_CORE block (no build defined it).

Removed measurement modes, which print costs: tasks/depth.jl and
tasks/switch.jl, signal-exit.py --matrix, and idbfs-check.mjs's fill, hydrate,
suspend and OPFS steps. One of them also asserted something: the suspend step
checked that 5,000 IndexedDB reads through a JSPI-suspending import return all
their bytes. That is the browser's behaviour rather than the host's, and no
test now makes it; the storage cases read IndexedDB through the host's own
path. mmap.jl's explicit, finalize and exit modes,
run only by hand before, are now tests; the last two end with the write-back
failure reported at exit, status 1.

Still run by hand: profile-heapsnapshot.py (needs a native Julia),
seed-timers.jl (needs the compiler's seed), the guest-pkgimage identities and
install checks (need commands linked with their main.c), loop-poll/ir (needs a
native build), and fs-event-poll.jl with an argument (it
then prints its samples without asserting them).
