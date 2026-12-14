// This file is a part of Julia. License is MIT: https://julialang.org/license

// The main of the run-time compiler fixtures (fixtures.mk, fixture_jit and jit-lean): boots
// the linked image and runs the check of the fixture's own object, the one of these it
// defines; jit-lean defines none and only boots.

#include "julia.h"
#include "julia_internal.h"

typedef int (*check_t)(int argc, char **argv);
extern int check_jit_tier(int argc, char **argv) __attribute__((weak));
extern int check_jit_worlds(int argc, char **argv) __attribute__((weak));
extern int check_jit_ffi(int argc, char **argv) __attribute__((weak));
extern int check_runtime_methods(int argc, char **argv) __attribute__((weak));

int main(int argc, char **argv)
{
    setvbuf(stdout, NULL, _IONBF, 0);
    libsupport_init();
    jl_parse_opts(&argc, &argv);
    uint64_t start = jl_hrtime();
    jl_init_(jl_preload_sysimg(""));
    printf("boot: %.1f ms\n", (jl_hrtime() - start) / 1e6);
    check_t checks[] = {check_jit_tier, check_jit_worlds, check_jit_ffi, check_runtime_methods};
    int status = 0;
    for (size_t i = 0; i < sizeof(checks) / sizeof(checks[0]); i++)
        if (checks[i])
            status = checks[i](argc, argv);
    jl_atexit_hook(status);
    return status;
}
