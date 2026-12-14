// This file is a part of Julia. License is MIT: https://julialang.org/license

// Julia scripts on an installed wasm64 command (INSTALL), offline, each in a depot of its own.

const args = '--startup-file=no --history-file=no';
const offline = (t) => ({
  JULIA_LOAD_PATH: '@:@stdlib', JULIA_DEPOT_PATH: `${t.work}/depot`, JULIA_PKG_OFFLINE: 'true',
});
// A script that must end with STATUS (default 0) and, when given, print LINE and HAS.
const script = (name, file, line, rest = {}) => ({
  name, needs: ['install'], timeout: 1800, env: offline,
  sh: `"$JULIA" ${args} ${rest.options ?? ''} "$TESTS/${file}" ${rest.argv ?? ''}`,
  expect: { status: rest.status ?? 0, ...(line ? { lines: [line] } : {}), ...(rest.has ? { has: rest.has } : {}) },
});
// A mapping whose write-back fails after its caller is gone reports the failure at exit.
const exitWriteBack = { status: 1, has: ['mmap write-back at exit: Bad file descriptor'] };

export default [
  { name: 'REPL: Ctrl-D at the prompt after a result', needs: ['install', 'pty'], timeout: 300,
    env: (t) => ({ ...offline(t), TERM: 'xterm' }),
    sh: `python3 "$TESTS/guest-jit-repl/repl-pty.py" --eof "$JULIA" ${args}` },
  { name: 'Pkg status', needs: ['install'], timeout: 600, env: offline,
    sh: `"$JULIA" ${args} --project="$WORK/env" -e 'using Pkg; Pkg.status()'`, expect: { has: [/Status `.*Project\.toml`/] } },
  { name: 'signal exit of the installed command', needs: ['install', 'python'], timeout: 600, env: offline,
    sh: `python3 "$TESTS/core/signal-exit.py" --julia -- "$JULIA" ${args} "$TESTS/julia/signal-exit.jl"`, expect: { oks: 12 } },
  script('recursive calls and parsing on the command and task stacks', 'julia/stack-depth.jl', 'stack checks passed'),
  script('callbacks with reference fields', 'guest-jit-ffi/refstruct.jl', 'reference callbacks passed'),
  script('child standard streams', 'julia/spawn-stdio.jl', 'child stdio and exit passed'),
  script('child descriptors', 'julia/spawn-fds.jl'),
  script('TCP echo with a task and a child', 'julia/sockets.jl', 'TCP task and child echo passed on 127.0.0.1'),
  script('signals', 'julia/signals.jl'),
  script('SignalCondition as the only event source', 'julia/signal-watch-wait.jl'),
  script('file-backed Mmap', 'julia/mmap.jl'),
  script('Mmap after its descriptor\'s duplicate is closed: munmap! refused', 'julia/mmap.jl', '', { argv: 'explicit' }),
  script('Mmap after its descriptor\'s duplicate is closed: finalized', 'julia/mmap.jl', 'finalizer returned to caller',
    { argv: 'finalize', ...exitWriteBack }),
  script('Mmap after its descriptor\'s duplicate is closed: live at exit', 'julia/mmap.jl', '', { argv: 'exit', ...exitWriteBack }),
  script('file events polled without busy waiting', 'julia/fs-event-poll.jl'),
  script('C stdout after the stdio objects are dropped', 'julia/stdio-uninit.jl'),
  script('interpreted floating-point multiply-add', 'julia/interpreted-fmuladd.jl', '', { options: '--compile=no' }),
  script('static LAPACK and sparse libraries', 'julia/static-linalg.jl'),
  script('linked LLVM C API', 'julia/static-llvm.jl'),
  script('LAPACK workspace for empty inputs', 'julia/lapack-empty-workspace.jl'),
  script('tasks suspended deep, collected while suspended', 'julia/tasks/copy.jl', ''),
  script('a task overflows its stack and recovers', 'julia/tasks/overflow.jl', 'task recursion and overflow recovery ok'),
  script('pipe writes queued from tasks', 'julia/tasks/pipe.jl', ''),
  script('task stacks of a cohort are reused', 'julia/tasks/tasks.jl', '', { argv: 'cohort 100' }),
  script('task stacks under churn are reused', 'julia/tasks/tasks.jl', '', { argv: 'churn 1000' }),
  script('profiler samples and wall-time blocks', 'julia/profile.jl', 'profile ok', { argv: 'interpreted' }),
  { name: 'loopback downloads set only options libcurl knows', needs: ['install', 'python'], timeout: 600, env: offline,
    sh: 'python3 "$TESTS/julia/downloads.py" "$JULIA"' },
  { name: 'a package header in the linked image is refused', needs: ['install', 'python'], timeout: 300,
    sh: '"$TESTS/julia/linked-heap-header.sh" "$INSTALL"' },
];
