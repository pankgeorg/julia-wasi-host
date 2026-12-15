// This file is a part of Julia. License is MIT: https://julialang.org/license

#include "../lib/check.h"
#include "wasi-host.h"

#include <fcntl.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>
#include <uv.h>

extern void *__attribute__((address_space(1))) __stack_pointer;

static void host_turn(void)
{
    uv__wasi_event_t unused;
    void *sp = __stack_pointer;
    uv__wasi_host_wait_import(0, &unused, 1, UINT64_MAX);
    __stack_pointer = sp;
}

static int renamed;
static int modified;
static int callbacks;

static void change(uv_fs_event_t *watch, const char *name, int events, int status)
{
    (void)watch;
    CHECK_EQ(status, 0);
    callbacks++;
    if (name && !strcmp(name, "watch-after")) {
        renamed |= events & UV_RENAME;
        modified |= events & UV_CHANGE;
    }
}

int main(int argc, char **argv)
{
    test_init();
    uv_loop_t loop;
    uv_fs_event_t watch, keeper;
    int browser = argc > 1 && !strcmp(argv[1], "browser");

    int fd = open("watch-before", O_WRONLY | O_CREAT | O_EXCL, 0600);
    CHECK(fd >= 0);
    CHECK_EQ(close(fd), 0);
    CHECK_EQ(uv_loop_init(&loop), 0);
    CHECK_EQ(uv_fs_event_init(&loop, &watch), 0);
    CHECK_EQ(uv_wasi_fs_event_count, 0);
    CHECK_EQ(uv_fs_event_start(&watch, change, ".", 0), 0);
    CHECK_EQ(uv_wasi_fs_event_count, 1);
    CHECK_EQ(rename("watch-before", "watch-after"), 0);
    if (browser) {
        fd = open("watch-after", O_WRONLY);
        CHECK(fd >= 0);
        CHECK_EQ(write(fd, "a", 1), 1);
        for (int turn = 0; !(renamed && modified) && turn < 8; turn++) {
            host_turn();
            uv_run(&loop, UV_RUN_NOWAIT);
        }
        CHECK(renamed && modified);
        puts("ok browser directory watch delivered rename and change");

        CHECK_EQ(mkdir("keeper", 0700), 0);
        CHECK_EQ(uv_fs_event_init(&loop, &keeper), 0);
        CHECK_EQ(uv_fs_event_start(&keeper, change, "keeper", 0), 0);
        int before_close = callbacks;
        CHECK_EQ(write(fd, "b", 1), 1);
        uv_close((uv_handle_t *)&watch, NULL);
        CHECK_EQ(uv_wasi_fs_event_count, 1);
        CHECK_EQ(write(fd, "c", 1), 1);
        for (int turn = 0; turn < 3; turn++) {
            host_turn();
            uv_run(&loop, UV_RUN_NOWAIT);
        }
        CHECK_EQ(callbacks, before_close);
        uv_close((uv_handle_t *)&keeper, NULL);
        CHECK_EQ(close(fd), 0);
        CHECK_EQ(rmdir("keeper"), 0);
        puts("ok uv_close dropped queued and future events");
    }
    else {
        for (int turn = 0; turn < 8; turn++)
            uv_run(&loop, UV_RUN_NOWAIT);
        CHECK_EQ(renamed, 0);
        puts("ok eight plain polls left the host callback pending");
        int turn = 0;
        while (!renamed && turn < 8) {
            host_turn();
            uv_run(&loop, UV_RUN_NOWAIT);
            turn++;
        }
        CHECK(renamed);
        printf("ok rename delivered within %d non-blocking host turn(s)\n", turn);
        uv_close((uv_handle_t *)&watch, NULL);
    }
    CHECK_EQ(unlink("watch-after"), 0);
    CHECK_EQ(uv_wasi_fs_event_count, 0);
    CHECK_EQ(uv_run(&loop, UV_RUN_NOWAIT), 0);
    CHECK_EQ(uv_loop_close(&loop), 0);
    return 0;
}
