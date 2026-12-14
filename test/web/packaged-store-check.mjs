// This file is a part of Julia. License is MIT: https://julialang.org/license

import { browserStorage } from '../../web-store.mjs';
import { MemFS, constants as C } from '../../memfs.mjs';
import { deleteStore, mountPersistent } from '../../idbfs.mjs';

const query = new URLSearchParams(location.search);
const relay = query.has('relay');
const forceDigest = query.has('force-digest');
const views = query.get('views');
const packaging = new URL(`/package/packaging.json${views ? `?views=${views}` : ''}`, location.href);
const post = (path, body) => fetch(new URL(path, location.href), { method: 'POST', body });
const check = (ok, message) => { if (!ok) throw new Error(message); };

// The fetch stays blocked until the worker has received the early requests.
function delayPackaging() {
  const fetchAsset = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (new URL(url).pathname === '/package/packaging.json') {
      await new Promise((resolve) => {
        const ops = [];
        function gate({ data }) {
          if (data.type === 'store') ops.push({ id: data.id, op: data.op });
          if (data.type !== 'release-packaging') return;
          self.removeEventListener('message', gate);
          postMessage({ type: 'packaging-released', ops });
          resolve();
        }
        self.addEventListener('message', gate);
        postMessage({ type: 'packaging-blocked' });
      });
    }
    return fetchAsset(url, init);
  };
}

// In the worker: the files of the worker's MemFS, changed on request.
function probeViews(memfs) {
  let fs = null;
  import(memfs).then(({ MemFS }) => {
    const add = MemFS.prototype.addFile;
    MemFS.prototype.addFile = function (...args) { fs = this; return add.apply(this, args); };
    postMessage({ type: 'views-ready' });
  });
  const read = (path) => {
    const fd = fs.openSync(path, 0);
    const b = new Uint8Array(fs.fstatSync(fd).size);
    fs.readSync(fd, b, 0, b.length, 0);
    fs.closeSync(fd);
    return new TextDecoder().decode(b);
  };
  self.addEventListener('message', ({ data }) => {
    if (data.type !== 'views-change') return;
    const all = () => ['/home/a', '/home/b', '/home/c'].map(read);
    const before = all();
    const b = fs.openSync('/home/b', 2);
    fs.ftruncateSync(b, 1);
    fs.closeSync(b);
    const truncated = all();
    const a = fs.openSync('/home/a', 2);
    fs.writeSync(a, Uint8Array.of(90), 0, 1, 3);
    const inPlace = all();
    fs.writeSync(a, Uint8Array.of(88), 0, 1, 5);
    fs.closeSync(a);
    postMessage({ type: 'views-changed', before, truncated, inPlace, grown: all() });
  });
}

const readText = (fs, path) => {
  const fd = fs.openSync(path, C.O_RDONLY);
  const b = new Uint8Array(fs.fstatSync(fd).size);
  fs.readSync(fd, b, 0, b.length, 0);
  fs.closeSync(fd);
  return new TextDecoder().decode(b);
};

// Files over adjacent or overlapping ranges of one part: a truncation, a
// write in place and a growth of one change only that file, in the worker
// and in the store reopened after the worker has gone.
async function viewsCheck() {
  const name = `packaged-views-${views}`;
  await deleteStore(name);
  const original = URL.createObjectURL;
  URL.createObjectURL = (blob) => original(new Blob([
    `(${probeViews})(${JSON.stringify(new URL('../../memfs.mjs', import.meta.url).href)});\n`, blob], { type: blob.type }));
  let worker;
  try { worker = store.openWorker({ blobWorker: true }); }
  finally { URL.createObjectURL = original; }
  const config = { args: ['packaged-guest'], persist: [{ path: '/home', name }] };
  let probed = false, loaded = false;
  const result = await new Promise((resolve, reject) => {
    const start = () => { if (probed && loaded) worker.postMessage({ type: 'start', config }); };
    worker.addEventListener('error', (event) => reject(new Error(event.message)));
    worker.addEventListener('message', ({ data }) => {
      if (data.type === 'error') reject(new Error(data.message));
      else if (data.type === 'views-ready') { probed = true; start(); }
      else if (data.type === 'loader-ready') { loaded = true; start(); }
      else if (data.type === 'started') store.flush().then(() => worker.postMessage({ type: 'views-change' }), reject);
      else if (data.type === 'views-changed') store.flush().then(() => resolve(data), reject);
    });
  });
  store.stop();
  const b = views === 'adjacent' ? 'ged' : 'kaged';
  const want = { before: ['packa', b, ' file'], truncated: ['packa', b[0], ' file'],
    inPlace: ['pacZa', b[0], ' file'], grown: ['pacZaX', b[0], ' file'] };
  check(JSON.stringify(result, Object.keys(want)) === JSON.stringify(want), `${views}: ${JSON.stringify(result)}`);
  const fs = new MemFS();
  const mount = await mountPersistent(fs, '/home', { name });
  check(mount.persistent, mount.reason);
  const stored = ['/home/a', '/home/b', '/home/c'].map((p) => readText(fs, p));
  await mount.close();
  await deleteStore(name);
  check(JSON.stringify(stored) === JSON.stringify(want.grown), `${views}, reloaded: ${JSON.stringify(stored)}`);
  await post('/log', `${views} file views: a truncation, a write and a growth change only their file, in memory and reloaded`);
}

// Metadata that arrives late, and the SHA-256 relay.
async function storeCheck() {
  if (relay) check(self.origin === 'null' && crypto.subtle, 'expected a secure document on an opaque origin');
  const original = URL.createObjectURL;
  URL.createObjectURL = (blob) => original(new Blob([
    relay ? (forceDigest ? "Object.defineProperty(crypto, 'subtle', { value: undefined });\n" : '')
      : `(${delayPackaging})();\n`,
    blob,
  ], { type: blob.type }));
  let worker;
  try { worker = store.openWorker({ blobWorker: true }); }
  finally { URL.createObjectURL = original; }

  const replies = new Map();
  const digests = [];
  let earlyStats;
  let ops;
  const config = { args: ['packaged-guest'], persist: [{ path: '/home', name: 'packaged-test' }] };
  await new Promise((resolve, reject) => {
    worker.addEventListener('error', (event) => reject(new Error(event.message)));
    worker.addEventListener('message', ({ data }) => {
      if (data.type === 'error') reject(new Error(data.message));
      else if (data.type === 'digest') digests.push(data.bytes.byteLength);
      else if (data.type === 'packaging-blocked') {
        earlyStats = store.stats();
        earlyStats.catch(reject);
        window.dispatchEvent(new Event('pagehide'));
        worker.postMessage({ type: 'release-packaging' });
      } else if (data.type === 'packaging-released') ops = data.ops;
      else if (data.type === 'loader-ready') worker.postMessage({ type: 'start', config });
      else if (data.type === 'store') replies.set(data.id, data);
      else if (data.type === 'started') resolve();
    });
  });

  let deadline;
  const timely = new Promise((_, reject) => {
    deadline = setTimeout(() => reject(new Error('home stats still pending after startup')), 5000);
  });
  const stats = await Promise.race([relay ? store.stats() : earlyStats, timely])
    .finally(() => clearTimeout(deadline));
  check(stats.length === 1 && stats[0].files === 1, 'packaged file missing from the mounted home');
  if (relay) {
    const pkg = await (await fetch(packaging)).json();
    const sizes = [pkg.code.size, Object.values(pkg.chunks)[0].length, pkg.fs.parts[0].length];
    check(sizes.every((size) => digests.includes(size)), `missing relay digest: ${digests}`);
    await post('/log', `SHA-256 relay verified split code, image chunk and file part (${forceDigest ? 'worker WebCrypto disabled' : 'natural fallback'})`);
  } else {
    check(ops.map(({ op }) => op).join(',') === 'stats,checkpoint', 'expected both requests before metadata arrived');
    await store.stats();
    const checkpoint = replies.get(ops[1].id);
    check(checkpoint && !checkpoint.error, 'early page-hide checkpoint did not complete');
    await post('/log', 'Early stats and page-hide checkpoint completed after delayed packaging');
  }
}

const store = browserStorage({ packaging });
let code = 1;
try {
  await (views ? viewsCheck() : storeCheck());
  code = 0;
} catch (error) {
  await post('/log', `FAIL: ${error.stack ?? error}`);
} finally {
  store.stop();
  await post('/done', JSON.stringify({ code }));
}
