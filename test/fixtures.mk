# This file is a part of Julia. License is MIT: https://julialang.org/license
#
# The test modules Julia's cli/wasm-fixtures.mk builds from this tree, by the link rules
# each needs. Included with fixture_src set to this directory; a fixture without a
# fixture_source_NAME is built from fixture_src/NAME.c.

# Commands over libuv that use the host's own interface as well.
fixture_uv_mains := uv-loop uv-fs uv-tty uv-net uv-spawn uv-modes uv-dup uv-paths uv-teardown \
	uv-interrupt uv-exepath uv-suspend uv-sockets uv-signals uv-output uv-fs-event web-signals
# Commands over libuv.
fixture_io := $(fixture_uv_mains) uv-abi uv-spawn-fds uv-child-output uv-pipe-relay \
	uv-path-bytes uv-path-spawn-watch
# Commands over libuv with file-backed mappings.
fixture_mapping := uv-file-mapping web-file-mapping
# Commands over the C library alone.
fixture_libc := uv-module uv-module-two uv-process-limits web-fatal-stack-task
# The runtime without a system image.
fixture_core := sockets-core gc-ceiling signal-watch signal-exit task-memory
# Mains that load an image with code compiled at run time.
fixture_jit := jit-methods jit-worlds jit-tier jit-ffi

fixture_source_uv-loop := $(fixture_src)/libuv/loop.c
fixture_source_uv-fs := $(fixture_src)/libuv/fs.c
fixture_source_uv-tty := $(fixture_src)/libuv/tty.c
fixture_source_uv-net := $(fixture_src)/libuv/net.c
fixture_source_uv-spawn := $(fixture_src)/libuv/spawn.c
fixture_source_uv-modes := $(fixture_src)/libuv/modes.c
fixture_source_uv-dup := $(fixture_src)/libuv/dup.c
fixture_source_uv-paths := $(fixture_src)/libuv/paths.c
fixture_source_uv-teardown := $(fixture_src)/libuv/teardown.c
fixture_source_uv-interrupt := $(fixture_src)/libuv/interrupt.c
fixture_source_uv-exepath := $(fixture_src)/libuv/exepath.c
fixture_source_uv-suspend := $(fixture_src)/libuv/suspend.c
fixture_source_uv-sockets := $(fixture_src)/libuv/sockets.c
fixture_source_uv-signals := $(fixture_src)/libuv/signals.c
fixture_source_uv-output := $(fixture_src)/libuv/output.c
fixture_source_uv-fs-event := $(fixture_src)/libuv/fs-event.c
fixture_source_uv-abi := $(fixture_src)/libuv/abi.c
fixture_source_uv-spawn-fds := $(fixture_src)/libuv/spawn-fds.c
fixture_source_uv-child-output := $(fixture_src)/libuv/child-output.c
fixture_source_uv-pipe-relay := $(fixture_src)/libuv/pipe-relay.c
fixture_source_uv-path-bytes := $(fixture_src)/libuv/path-bytes.c
fixture_source_uv-path-spawn-watch := $(fixture_src)/libuv/path-spawn-watch.c
fixture_source_uv-file-mapping := $(fixture_src)/libuv/file-mapping.c
fixture_source_uv-module := $(fixture_src)/libuv/module.c
fixture_source_uv-module-two := $(fixture_src)/libuv/module.c
fixture_source_uv-process-limits := $(fixture_src)/libuv/process-limits.c
fixture_source_web-signals := $(fixture_src)/web/signals.c
fixture_source_web-file-mapping := $(fixture_src)/web/file-mapping.c
fixture_source_web-fatal-stack-task := $(fixture_src)/web/fatal-stack-task.c
fixture_source_sockets-core := $(fixture_src)/core/sockets.c
fixture_source_gc-ceiling := $(fixture_src)/core/gc-ceiling.c
fixture_source_signal-watch := $(fixture_src)/core/signal-watch.c
fixture_source_signal-exit := $(fixture_src)/core/signal-exit.c
fixture_source_task-memory := $(fixture_src)/core/task-memory.c
fixture_source_core-image := $(fixture_src)/core/core-image.c
fixture_source_libuv-tests := $(fixture_src)/libuv/upstream.c
fixture_libuv_test_header := $(fixture_src)/libuv/upstream.h
fixture_source_jit-tier := $(fixture_src)/guest-jit-tier/main.c
fixture_source_jit-lean := $(fixture_src)/guest-jit-link/main.c
fixture_source_jit-methods := $(fixture_src)/guest-jit-link/main.c
fixture_source_jit-worlds := $(fixture_src)/guest-jit-worlds/main.c
fixture_source_jit-ffi := $(fixture_src)/guest-jit-ffi/main.c
