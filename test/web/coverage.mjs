// This file is a part of Julia. License is MIT: https://julialang.org/license

// V8 coverage of every page and worker of a Chromium started with
// --remote-debugging-port=0, for tools/coverage.mjs. The page is opened
// through the protocol so that its first script already runs measured.
// Counters are read every second and when the run ends, since a worker can
// end before the page reports.

import fs from 'node:fs';
import path from 'node:path';

export async function startCoverage(profile, url, dir) {
  const portFile = path.join(profile, 'DevToolsActivePort');
  let lines = null;
  for (let i = 0; i < 300 && !lines; i++) {
    try { lines = fs.readFileSync(portFile, 'utf8').trim().split('\n'); } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  if (!lines || lines.length < 2) throw new Error('coverage: the browser opened no debugging port');
  const ws = new WebSocket(`ws://127.0.0.1:${lines[0]}${lines[1]}`);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let next = 1;
  const pending = new Map();
  const sessions = new Set();
  const samples = [];
  const send = (method, params = {}, sessionId) => new Promise((resolve) => {
    const id = next++;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });
  const attach = { autoAttach: true, waitForDebuggerOnStart: true, flatten: true };
  ws.onmessage = async ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) {
      pending.get(message.id)?.(message.result ?? null);
      pending.delete(message.id);
    } else if (message.method === 'Target.attachedToTarget') {
      const { sessionId } = message.params;
      sessions.add(sessionId);
      await send('Profiler.enable', {}, sessionId);
      await send('Profiler.startPreciseCoverage', { callCount: true, detailed: true }, sessionId);
      await send('Target.setAutoAttach', attach, sessionId);
      await send('Runtime.runIfWaitingForDebugger', {}, sessionId);
    } else if (message.method === 'Target.detachedFromTarget') {
      sessions.delete(message.params.sessionId);
    }
  };
  async function take() {
    for (const sessionId of [...sessions]) {
      const result = await Promise.race([send('Profiler.takePreciseCoverage', {}, sessionId),
        new Promise((r) => setTimeout(r, 2000, null))]);
      const scripts = result?.result?.filter((script) => script.url.startsWith('http')) ?? [];
      if (scripts.length) samples.push(scripts);
    }
  }
  await send('Target.setAutoAttach', attach);
  await send('Target.createTarget', { url });
  const timer = setInterval(take, 1000);
  return async function stop() {
    clearInterval(timer);
    await take();
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `browser-${process.pid}-${Date.now()}.json`);
    fs.writeFileSync(file, JSON.stringify(samples.map((result) => ({ result }))));
    ws.close();
  };
}
