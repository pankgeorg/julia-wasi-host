# This file is a part of Julia. License is MIT: https://julialang.org/license

# Signals a Julia process sends itself end it, or are ignored or caught, without
# reaching the process that hosts it, and a Julia writer sees its reader's exit
# as EPIPE. test/libuv/signals.c checks the host's side for any module.

using Test

julia = `$(Base.julia_cmd()) --startup-file=no --color=no`
selfkill(sig) = "ccall(:uv_kill, Cint, (Cint, Cint), getpid(), $sig)"

@testset "A signal the process sends itself" begin
    @test ccall(:uv_kill, Cint, (Cint, Cint), getpid(), 0) == 0
    for sig in (Base.SIGTERM, Base.SIGKILL, Base.SIGQUIT)
        p = run(pipeline(`$julia -e "$(selfkill(sig)); sleep(5); exit(7)"`, stderr=devnull), wait=false)
        wait(p)
        @test p.termsignal == sig
        @test p.exitcode == 0
    end
    # WASI Julia ignores SIGPIPE and SIGUSR1. SIGCHLD and SIGWINCH are ignored by default.
    ignored = (Base.SIGPIPE, Base.SIGUSR1, Base.SIGCHLD, Base.SIGWINCH)
    code = "for s in $ignored; $(selfkill("s")) == 0 || exit(2); end; exit(3)"
    @test run(ignorestatus(`$julia -e $code`)).exitcode == 3
    # SIGINT interrupts, before the process next waits
    code = """
        Base.exit_on_sigint(false)
        try
            $(selfkill(Base.SIGINT))
            sleep(5)
            exit(7)
        catch e
            exit(e isa InterruptException ? 6 : 8)
        end
        """
    @test run(ignorestatus(`$julia -e $code`)).exitcode == 6
end

@testset "A Julia writer whose reader exits" begin
    writer = """
        try
            while true
                println("y")
            end
        catch e
            exit(e isa Base.IOError && e.code == Base.UV_EPIPE ? 4 : 5)
        end
        """
    procs = run(pipeline(`$julia -e $writer`, `head -n 1`, devnull), wait=false)
    @test timedwait(() -> process_exited(procs), 60) === :ok
    process_exited(procs) || (kill(procs, Base.SIGKILL); wait(procs))
    @test procs.processes[1].exitcode == 4
    @test procs.processes[2].exitcode == 0
end
