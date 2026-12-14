# This file is a part of Julia. License is MIT: https://julialang.org/license

using Test

julia = `$(Base.julia_cmd()) --startup-file=no --color=no`

# The host's side of descriptors passed to children (sparse slots, sockets, files,
# descriptors not passed on, the environment) is checked for any module by
# test/libuv/spawn-fds.c and test/libuv/spawn.c.

@testset "Julia child processes" begin
    cat = `$julia -e 'write(stdout, read(stdin))'`
    emit = `$julia -e 'println("first"); println(stderr, "second")'`
    quiet = pipeline(emit; stderr=devnull)
    @test read(pipeline(quiet, cat), String) == "first\n"
    @test read(pipeline(quiet, cat & cat), String) == "first\n"
    mktempdir() do dir
        path = joinpath(dir, "out")
        run(pipeline(quiet; stdout=path))
        run(pipeline(quiet; stdout=path, append=true))
        @test read(pipeline(path, cat), String) == "first\nfirst\n"
        @test success(pipeline(emit; stdout=devnull, stderr=devnull))
        cmd = addenv(Cmd(`$julia -e 'println(get(ENV, "SPAWN_FDS", "")); println(pwd())'`; dir),
                     "SPAWN_FDS" => "value with spaces")
        @test read(cmd, String) == "value with spaces\n$dir\n"
        svc = `$julia -e 'println(get(ENV, "SPAWN_FDS", ""))'`
        withenv("SPAWN_FDS" => "inherited") do
            @test read(svc, String) == "inherited\n"
            @test read(addenv(svc, "SPAWN_FDS" => "override"), String) == "override\n"
        end
    end

    binary = repeat(UInt8[0x00, 0x0a, 0x80, 0xff], 1 << 19)
    open(cat, "r+") do proc
        @sync begin
            @async begin
                write(proc, binary)
                closewrite(proc)
            end
            @test read(proc) == binary
        end
    end

    out = IOBuffer()
    open(cat, "w", out) do proc
        write(proc, "write only")
    end
    @test String(take!(out)) == "write only"
    @test open(read, `$julia -e 'write(stdout, UInt8[0, 0xff])'`) == UInt8[0, 0xff]

    p = run(ignorestatus(`$julia -e 'exit(23)'`))
    @test process_exited(p) && !process_running(p)
    @test p.exitcode == 23
    @test_throws ProcessFailedException run(`$julia -e 'exit(23)'`)
    for (signal, detached) in ((Base.SIGTERM, false), (Base.SIGKILL, true))
        cmd = Cmd(`$julia -e 'println("ready"); sleep(30)'`; detach=detached)
        proc = open(cmd)
        try
            @test readline(proc) == "ready"
            @test process_running(proc) && !process_exited(proc)
            @test_throws Base.IOError kill(proc, typemax(Cint))
            kill(getpid(proc), 0)
            kill(proc, signal)
            wait(proc)
            @test process_exited(proc) && proc.termsignal == signal
            kill(proc)
        finally
            process_running(proc) && kill(proc, Base.SIGKILL)
            wait(proc)
            close(proc.out)
        end
    end

    watcher = open(`$julia -e 'Base.exit_on_sigint(false);
                              try; println("ready"); sleep(30);
                              catch e; e isa InterruptException || rethrow(); println("interrupted"); end'`)
    try
        @test readline(watcher) == "ready"
        # SIGINT is caught only while the child waits; before that it takes
        # the default action and ends the child.
        sleep(0.25)
        kill(watcher, Base.SIGINT)
        @test readline(watcher) == "interrupted"
        @test success(watcher)
    finally
        process_running(watcher) && kill(watcher, Base.SIGKILL)
        wait(watcher)
        close(watcher.out)
    end

    mktempdir() do dir
        marker = joinpath(dir, "detached")
        worker_code = "sleep(1); write($(repr(marker)), \"done\")"
        supervisor_code = """
            worker = Cmd(vcat(Base.julia_cmd().exec, ["-e", $(repr(worker_code))]))
            println(getpid(run(detach(worker); wait=false)))
            """
        pid = parse(Cint, readchomp(`$julia -e $supervisor_code`))
        completed = timedwait(() -> isfile(marker) && read(marker, String) == "done", 20)
        @test completed === :ok
        if completed !== :ok
            try
                kill(pid, Base.SIGKILL)
            catch e
                e isa Base.IOError && e.code == Base.UV_ESRCH || rethrow()
            end
        end
    end

    cmd = `$julia -e 'write(stdout, "done"); closewrite(stdout); close(stdout); read(stdin, UInt8)'`
    proc = open(cmd, "r+")
    try
        @test read(proc.out, String) == "done"
        @test process_running(proc)
        write(proc, 0x01)
        closewrite(proc)
        @test success(proc)
    finally
        process_running(proc) && kill(proc, Base.SIGKILL)
        wait(proc)
    end
end
