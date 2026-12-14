// This file is a part of Julia. License is MIT: https://julialang.org/license

// Commands over libuv and the host interface (test/libuv), at each memory width.

const w = (fixture, rest) => ({ widths: true, needs: ['build'], fixtures: [fixture], ...rest });
const run = (fixture, ...args) => `"$NODE" "$HOST" ${args.join(' ')} "$M/${fixture}.wasm"`;

const abiModes = ['nowait', 'stack', 'capacity', 'steal', 'restart', 'waiters', 'tcpclose'];

// interrupt-run.py HOW ... with uv-interrupt's MODE: the output must have these lines
// (strings, or RegExps), and the status line.
const interrupt = (title, how, mode, status, ...has) => w('uv-interrupt', {
  name: `uv-interrupt: ${title}`, needs: ['build', 'python'], timeout: 60,
  sh: `python3 "$TESTS/lib/interrupt-run.py" ${how} "$NODE" "$HOST" "$M/uv-interrupt.wasm" ${mode}`,
  expect: { lines: [`status ${status}`], has },
});

export default [
  w('uv-loop', { name: 'uv-loop', cmd: (t) => [t.node, `${t.tests}/lib/driver.mjs`, t.mod('uv-loop')], expect: { okCount: 10 } }),
  w('uv-fs', { name: 'uv-fs', sh: run('uv-fs'), expect: { okCount: 11 } }),
  w('uv-tty', { name: 'uv-tty on a pty', needs: ['build', 'pty'], timeout: 90,
    sh: `python3 "$TESTS/lib/pty-run.py" 60 "$NODE" "$HOST" "$M/uv-tty.wasm" tty tty`,
    expect: { lines: ['got x in raw mode', 'pass uv-tty'] } }),
  w('uv-tty', { name: 'uv-tty from and to files',
    sh: `seq 1 20000 > in.txt && ${run('uv-tty')} file file < in.txt > out.txt; s=$?; cat out.txt; exit $s`,
    expect: { has: ['read 108894 bytes'], lines: ['pass uv-tty'] } }),
  w('uv-tty', { name: 'uv-tty from and to pipes',
    sh: `set -o pipefail; seq 1 20000 | ${run('uv-tty')} pipe pipe | cat`, expect: { has: ['read 108894 bytes'], lines: ['pass uv-tty'] } }),
  w('uv-net', { name: 'uv-net', sh: run('uv-net'), expect: { okCount: 6 } }),
  w('uv-spawn', { name: 'uv-spawn', timeout: 30, sh: run('uv-spawn'), expect: { okCount: 10 } }),
  w('uv-spawn-fds', { name: 'uv-spawn-fds', timeout: 30, sh: run('uv-spawn-fds'), expect: { okCount: 6 } }),
  w('uv-spawn-fds', { name: 'uv-spawn-fds with --self-spawn', timeout: 30, sh: run('uv-spawn-fds', '--self-spawn'), expect: { okCount: 6 } }),
  w('uv-child-output', { name: 'uv-child-output', timeout: 150, sh: run('uv-child-output'), expect: { okCount: 49 } }),
  w('uv-pipe-relay', { name: 'uv-pipe-relay', timeout: 180, sh: run('uv-pipe-relay'), expect: { okCount: 111 } }),
  w('uv-process-limits', { name: 'uv-process-limits', sh: run('uv-process-limits'), expect: { okCount: 1 } }),
  w('uv-fs-event', { name: 'uv-fs-event without waiting', timeout: 30, sh: run('uv-fs-event'), expect: { okCount: 2 } }),
  w('uv-file-mapping', { name: 'uv-file-mapping', timeout: 120,
    // Mapped writes reach the file at exit, and not when the file changed under the mapping.
    sh: `${run('uv-file-mapping')} && echo "-- exit" && ${run('uv-file-mapping')} exit &&
         echo "-- verify-exit" && ${run('uv-file-mapping')} verify-exit &&
         echo "-- exit-conflict" && { ${run('uv-file-mapping')} exit-conflict; echo "exit-conflict status $?"; } &&
         echo "mapping.bin: $(cat mapping.bin)"`,
    expect: { okCount: 5, has: ['mmap write-back at exit:'], lines: ['exit-conflict status 1', 'mapping.bin: F'] } }),
  ...abiModes.map((mode) => w('uv-abi', { name: `uv-abi ${mode}`,
    sh: `set -o pipefail; printf 'x\\n' | "$NODE" "$TESTS/libuv/abi-driver.mjs" "$ROOT" "$M/uv-abi.wasm" ${mode}`,
    expect: { okCount: 1 } })),
  w('uv-abi', { name: 'uv-abi stdout to a pipe nobody reads yet', needs: ['build', 'python'],
    sh: 'python3 "$TESTS/libuv/backpressure.py" "$NODE" "$ROOT" "$M/uv-abi.wasm"', expect: { okCount: 1 } }),
  w('uv-module', { name: "uv-module: the host module's name is the module's", sh: run('uv-module'), expect: { lines: ['ok module name'] } }),
  w('uv-module-two', { name: 'uv-module: a module that names two host modules is refused',
    sh: run('uv-module-two'), expect: { status: 'nonzero', has: ['several modules'] } }),
  w('uv-module', { name: 'uv-module: --module-name must match the module', needs: ['build', 'source'],
    sh: `m=$(sed -n 's/^#define JL_WASM_HOST_MODULE "\\([A-Za-z0-9_]*\\)".*/\\1/p' "$JULIA_SOURCE/src/wasm-host.h")
         ${run('uv-module', '--module-name="$m"')}; echo "status $? for $m"`,
    expect: { check: (out) => {
      const m = /^status (\d+) for (\w+)$/m.exec(out);
      if (!m || m[1] === '0') return 'not refused';
      if (!out.includes(`not "${m[2]}"`)) return `the refusal does not name ${m[2]}`;
    } } }),
  ...[['with startup HOME', '--env=HOME=/startup-homedir'], ['without startup HOME', '']].map(([how, home]) => w('uv-modes', {
    name: `uv-modes ${how}`,
    sh: `. "$TESTS/lib/chown-error.sh"; export TEST_UID=$(id -u) TEST_GID=$(id -g) TEST_UMASK=$(umask)
         e=$(root_chown_error) || exit 3
         ${run('uv-modes', `--dir="$PWD" ${home} --env=TEST_UID --env=TEST_UMASK --env=TEST_ROOT_CHOWN_ERROR=$e`)}`,
    expect: { okCount: 9 } })),
  w('uv-dup', { name: 'uv-dup', sh: run('uv-dup'), expect: { okCount: 6 } }),
  w('uv-paths', { name: 'uv-paths, confined to one preopen',
    sh: `mkdir box outside && echo secret > outside/secret && echo keep > outside/sock && cd box &&
         TEST_BOX="$PWD" TEST_OUTSIDE="$WORK/outside" ${run('uv-paths', '--dir="$PWD::/box" --env=TEST_BOX --env=TEST_OUTSIDE')} &&
         echo "outside: $(cat ../outside/secret) $(cat ../outside/sock) $(ls ../outside | wc -l)"`,
    expect: { okCount: 11, lines: ['outside: secret keep 2'] } }),
  w('uv-paths', { name: 'uv-paths, confined, with --allow-processes',
    sh: `mkdir box outside && cd box && TEST_BOX="$PWD" TEST_OUTSIDE="$WORK/outside" HOME=/nowhere \\
         ${run('uv-paths', '--dir="$PWD::/box" --allow-processes --env=TEST_BOX --env=TEST_OUTSIDE --env=TEST_PROCESSES=1')}`,
    expect: { okCount: 3 } }),
  ...['exit', 'trap'].map((mode) => w('uv-teardown', { name: `uv-teardown: ${mode}, then nothing left`, timeout: 45,
    // The module's standard streams are files: pipes would stay open at the host.
    sh: `"$NODE" "$TESTS/libuv/teardown-driver.mjs" "$ROOT" "$M/uv-teardown.wasm" ${mode} < <(sleep 40 2> /dev/null) > out.txt 2>&1; s=$?; cat out.txt; exit $s`,
    expect: { has: [/^ok teardown/m] } })),
  interrupt('SIGINT while waiting', 'signal - 30', 'respond', 0, 'interrupted'),
  interrupt('a second SIGINT within 1 s ends a module that ignores the first', 'signal 0.3 30', 'ignore', 130, 'host: interrupted'),
  { ...interrupt('SIGINTs 1.5 s apart are interrupts', 'signal 1.5,0.3 30', 'ignore', 130),
    expect: { lines: ['status 130'], count: [[/ignored an interrupt/, 2]] } },
  { ...interrupt('SIGINT while computing ends a module that never yields', 'signal - 30', 'busy', 0), expect: { lines: ['signal 2'] } },
  interrupt('SIGINT while computing reaches a module that yields', 'signal - 30', 'yield', 0, 'interrupted while computing'),
  interrupt('a second SIGINT ends a yielding module that ignores the first', 'signal 0.3 30', 'yieldignore', 130,
    'ignored an interrupt while computing', 'host: interrupted'),
  interrupt('a waiting preview1 read ends with EINTR', 'signal - 30', 'read', 0, 'read: EINTR'),
  interrupt('a waiting preview1 poll ends with EINTR', 'signal - 30', 'poll', 0, 'poll: EINTR'),
  interrupt('a second SIGINT ends the run though nobody reads its output', 'stalled 0.3 15', 'flood', 130, 'host: interrupted'),
  { ...interrupt('^C in raw mode, standard input not read, is not input', 'char 30', 'raw', 0, 'interrupted'),
    expect: { lines: ['status 0'], has: ['interrupted'], lacks: ['also input'] } },
  interrupt('^C in raw mode is data while standard input is read', 'char 30', 'rawread', 0, 'read the interrupt character'),
  w('uv-exepath', { name: 'uv-exepath: through the launcher, linked through a relative link',
    sh: `mkdir bin other && cp "$M/uv-exepath.wasm" bin/prog.wasm && ln -s "$ROOT/launcher.sh" hop && ln -s ../hop bin/prog &&
         TEST_LAUNCHER="$PWD/bin/prog" bin/prog`,
    expect: { okCount: 4 } }),
  w('uv-exepath', { name: 'uv-exepath: through a copy of the launcher, module and loader by option',
    sh: `mkdir bin other && cp "$M/uv-exepath.wasm" bin/prog.wasm && cp "$ROOT/launcher.sh" other/prog &&
         TEST_LAUNCHER="$PWD/other/prog" WASM_HOST="$HOST" WASM_MODULE="$PWD/bin/prog.wasm" other/prog`,
    expect: { okCount: 4 } }),
  w('uv-suspend', { name: 'uv-suspend: waiting imports from both kinds of entry', timeout: 75,
    sh: `mkfifo fifo && "$NODE" "$TESTS/libuv/suspend-driver.mjs" "$ROOT" "$M/uv-suspend.wasm" fifo 0<> fifo`,
    expect: { okCount: 20 } }),
  w('uv-sockets', { name: 'uv-sockets', sh: run('uv-sockets'), expect: { okCount: 8 } }),
  w('uv-signals', { name: 'uv-signals', timeout: 240, sh: run('uv-signals'), expect: { okCount: 21 } }),
  w('uv-signals', { name: 'uv-signals, confined', timeout: 30, sh: `mkdir cwd && ${run('uv-signals', '--dir="$PWD/cwd::/work"')} policy`,
    expect: { okCount: 2 } }),
  w('uv-signals', { name: "uv-signals: the module's stdout read by head -n 1", timeout: 30,
    sh: `${run('uv-signals')} spam | head -n 1 > out.txt; echo "status \${PIPESTATUS[*]}"; echo "read $(cat out.txt)"`,
    expect: { lines: ['status 141 0', 'read y'] } }),
  w('uv-output', { name: 'uv-output', timeout: 300, sh: run('uv-output'), expect: { okCount: 9 } }),
  w('uv-path-bytes', { name: 'uv-path-bytes: names that are not UTF-8', sh: `${run('uv-path-bytes', '--dir="$PWD"')} "$PWD"` }),
  w('uv-path-spawn-watch', { name: 'uv-path-spawn-watch: a child and a watch on a name that is not UTF-8', timeout: 60,
    sh: `${run('uv-path-spawn-watch', '--dir="$PWD" --allow-processes')} "$PWD"` }),
  { name: "libuv's own tests", widths: true, slow: true, needs: ['build'], timeout: 1800,
    sh: '"$TESTS/libuv/upstream.sh" "$W" "$BUILD" "$WORK/out"', expect: {} },
];
