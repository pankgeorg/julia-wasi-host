/* This file is a part of Julia. License is MIT: https://julialang.org/license */

/* Assertions for the host's C tests: a failed check prints where and why
 * and exits with status 1. */

#ifndef CHECK_H
#define CHECK_H

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <uv.h>

#define CHECK(c)                                                          \
  do {                                                                    \
    if (!(c)) {                                                           \
      fprintf(stderr, "FAIL %s:%d: %s\n", __FILE__, __LINE__, #c);        \
      exit(1);                                                            \
    }                                                                     \
  } while (0)

#define CHECK_EQ(a, b)                                                    \
  do {                                                                    \
    long long a_ = (long long) (a), b_ = (long long) (b);                 \
    if (a_ != b_) {                                                       \
      fprintf(stderr, "FAIL %s:%d: %s == %s (%lld != %lld%s%s)\n",        \
              __FILE__, __LINE__, #a, #b, a_, b_,                         \
              a_ < 0 && a_ > -5000 ? ", " : "",                           \
              a_ < 0 && a_ > -5000 ? uv_err_name((int) a_) : "");         \
      exit(1);                                                            \
    }                                                                     \
  } while (0)

#define OK(name) printf("ok %s\n", name)

/* A child's standard streams, as initializers of uv_stdio_container_t: none, the
 * parent's descriptor FD (none when FD < 0), or a new pipe P that the child reads
 * and/or writes (HOW is UV_READABLE_PIPE, UV_WRITABLE_PIPE or both). */
#define STDIO_IGNORE {UV_IGNORE, {0}}
#define STDIO_FD(fd) {(uv_stdio_flags) ((fd) < 0 ? UV_IGNORE : UV_INHERIT_FD), {.file = (fd)}}
#define STDIO_PIPE(p, how) {(uv_stdio_flags) (UV_CREATE_PIPE | (how)), {.stream = (uv_stream_t*) (p)}}

/* Options that run ARGV (ARGV[0] the file) with COUNT standard streams; the
 * rest (env, cwd, flags) are zero. */
static inline uv_process_options_t child_options(char** argv, uv_stdio_container_t* stdio,
                                                 int count, uv_exit_cb exit_cb) {
  uv_process_options_t o;

  memset(&o, 0, sizeof(o));
  o.file = argv[0];
  o.args = argv;
  o.stdio = stdio;
  o.stdio_count = count;
  o.exit_cb = exit_cb;
  return o;
}

/* Line-buffered output; the module's working directory is the host's
 * (PWD). */
static void test_init(void) {
  const char* pwd;

  setvbuf(stdout, NULL, _IOLBF, 0);
  pwd = getenv("PWD");
  if (pwd != NULL)
    CHECK(chdir(pwd) == 0);
}

#endif
