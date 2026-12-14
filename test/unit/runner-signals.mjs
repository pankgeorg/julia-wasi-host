// This file is a part of Julia. License is MIT: https://julialang.org/license

// The runner ends what it started when it is signalled: a command that ignores
// SIGTERM, and a grandchild it left in its process group, are gone once the runner
// has exited with 128+N; a command that traps SIGTERM gets to run its trap first.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

if (process.argv[2] === 'child') {
  const { execute } = await import('../lib/runner.mjs');
  const dir = process.argv[3];
  execute(['bash', '-c', `trap '' TERM; sleep 600 & echo $! > ${dir}/stubborn; wait`], { timeout: 600 });
  execute(['bash', '-c', `trap 'echo trapped > ${dir}/trapped; exit 1' TERM; echo $$ > ${dir}/polite; sleep 600 & wait`], { timeout: 600 });
  setInterval(() => {}, 1000);
} else {
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  for (const [sig, status] of [['SIGTERM', 143], ['SIGINT', 130]]) {
    const dir = mkdtempSync(join(tmpdir(), 'runner-signals-'));
    const runner = spawn(process.execPath, [import.meta.filename, 'child', dir], { stdio: 'inherit' });
    for (let i = 0; i < 200 && !(existsSync(join(dir, 'stubborn')) && existsSync(join(dir, 'polite'))); i++) await sleep(50);
    const pids = ['stubborn', 'polite'].map((f) => Number(readFileSync(join(dir, f), 'utf8')));
    runner.kill(sig);
    const [code, signal] = await once(runner, 'exit');
    assert.equal(code ?? signal, status, `${sig}: runner status`);
    await sleep(200);
    for (const pid of pids) assert.ok(!alive(pid), `${sig}: process ${pid} outlived the runner`);
    assert.equal(readFileSync(join(dir, 'trapped'), 'utf8'), 'trapped\n', `${sig}: trap did not run`);
    rmSync(dir, { recursive: true, force: true });
    console.log(`ok ${sig}: children ended, runner status ${status}`);
  }
}
