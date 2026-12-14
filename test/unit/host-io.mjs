// This file is a part of Julia. License is MIT: https://julialang.org/license

// Reads and writes of the portable host (kernel.mjs, wasi.mjs, uv.mjs) on
// descriptors of the kernel, at both widths.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { E, Kernel, Memory, PipeEnd } from '../../kernel.mjs';
import { uvHost } from '../../uv.mjs';
import { wasi } from '../../wasi.mjs';
import { nodeSystem } from '../../node.mjs';
import { OP } from '../../abi.mjs';

const sys = {
  identity: () => ({ uid: 0, gid: 0 }),
  signal: () => 0,
  monotonicNs: () => process.hrtime.bigint(),
  setImmediate, clearImmediate,
};

function host(is64) {
  const memory = new WebAssembly.Memory({ initial: 32 });
  const mem = new Memory(is64, () => memory);
  const kernel = new Kernel();
  const uv = uvHost({ mem, kernel, sys, is64 });
  return { memory, mem, kernel, uv, P: is64 ? BigInt : Number };
}

// A stream that records the buffers it is given.
class Recorder {
  constructor(data) { this.data = data; this.seen = []; }
  read(u8) {
    this.seen.push(u8);
    const n = Math.min(u8.length, this.data.length);
    if (n === 0) return -E.AGAIN;
    u8.set(this.data.subarray(0, n));
    this.data = this.data.subarray(n);
    return n;
  }
  nread() { return this.data.length; }
}

for (const is64 of [false, true]) {
  const width = is64 ? 64 : 32;
  const { memory, mem, kernel, uv, P } = host(is64);
  const S = mem.S;
  const iov = (at, list) => list.forEach(([p, n], i) => { mem.setSize(at + 2 * i * S, p); mem.setSize(at + (2 * i + 1) * S, n); });

  // RECVFROM reads a stream straight into the module's buffers, which may
  // be far larger than what is there: no copy of their size is made.
  {
    const d = new Recorder(Uint8Array.from({ length: 10 }, (_, i) => i + 1));
    const fd = kernel.alloc(d);
    mem.setI32(0, fd);
    iov(1024, [[4096, 6], [8192, 100000]]);
    mem.setSize(8, 1024);
    mem.setSize(8 + S, 2);
    assert.equal(uv.imports.io(OP.RECVFROM, P(0), P(16 + 2 * S), P(512), P(160), 0n), 0);
    assert.equal(mem.u64(512), 10n);
    assert.deepEqual([...mem.bytes(4096, 6)], [1, 2, 3, 4, 5, 6]);
    assert.deepEqual([...mem.bytes(8192, 4)], [7, 8, 9, 10]);
    assert.ok(d.seen.every((u8) => u8.buffer === memory.buffer), 'reads go to the module memory');
    assert.equal(uv.imports.io(OP.RECVFROM, P(0), P(16 + 2 * S), P(512), P(160), 0n), -E.AGAIN);
    kernel.close(fd);
    console.log(`ok ${width} RECVFROM reads a stream into memory`);
  }

  // A pipe read through several buffers takes what is queued, in order.
  {
    const [r, w] = PipeEnd.pair(kernel, false);
    const rfd = kernel.alloc(r), wfd = kernel.alloc(w);
    assert.equal(w.write(Uint8Array.of(1, 2, 3)), 3);
    mem.setI32(0, rfd);
    iov(1024, [[4096, 2], [8192, 1 << 20]]);
    mem.setSize(8, 1024);
    mem.setSize(8 + S, 2);
    assert.equal(uv.imports.io(OP.RECVFROM, P(0), P(16 + 2 * S), P(512), P(160), 0n), 0);
    assert.equal(mem.u64(512), 3n);
    assert.deepEqual([...mem.bytes(4096, 2), ...mem.bytes(8192, 1)], [1, 2, 3]);
    kernel.close(wfd);
    assert.equal(uv.imports.io(OP.RECVFROM, P(0), P(16 + 2 * S), P(512), P(160), 0n), 0);
    assert.equal(mem.u64(512), 0n);
    kernel.close(rfd);
    console.log(`ok ${width} RECVFROM reads a pipe across buffers`);
  }

  // A datagram goes across the buffers whole; what does not fit is dropped.
  {
    const msg = Uint8Array.of(9, 8, 7, 6, 5);
    const d = {
      msgs: [msg], refs: 0, release() {},
      nread() { return this.msgs[0]?.length ?? 0; },
      recvfrom(u8) {
        const m = this.msgs.shift();
        if (!m) return -E.AGAIN;
        u8.set(m.subarray(0, u8.length));
        return { count: Math.min(u8.length, m.length), truncated: m.length > u8.length,
          addr: { family: 'inet', address: '127.0.0.1', port: 7 } };
      },
    };
    const fd = kernel.alloc(d);
    mem.setI32(0, fd);
    iov(1024, [[4096, 2], [8192, 2]]);
    mem.setSize(8, 1024);
    mem.setSize(8 + S, 2);
    assert.equal(uv.imports.io(OP.RECVFROM, P(0), P(16 + 2 * S), P(512), P(160), 0n), 0);
    assert.equal(mem.u64(512), 4n);
    assert.equal(mem.u32(520), 1);
    assert.deepEqual([...mem.bytes(4096, 2), ...mem.bytes(8192, 2)], [9, 8, 7, 6]);
    assert.equal(mem.u16(512 + 16 + 2), 7);
    kernel.close(fd);
    console.log(`ok ${width} RECVFROM gives one datagram across buffers`);
  }

  // An empty request still reaches the descriptor: a write-only pipe says
  // EBADF, with no buffers, with empty buffers, and with one of each.
  {
    const [, w] = PipeEnd.pair(kernel, false);
    const wfd = kernel.alloc(w);
    mem.setI32(0, wfd);
    mem.setSize(8, 1024);
    for (const list of [[], [[4096, 0]], [[4096, 0], [8192, 0]]]) {
      iov(1024, list);
      mem.setSize(8 + S, list.length);
      assert.equal(uv.imports.io(OP.RECVFROM, P(0), P(16 + 2 * S), P(512), P(160), 0n), -E.BADF);
    }
    kernel.close(wfd);
    console.log(`ok ${width} RECVFROM of nothing from a write-only pipe is EBADF`);
  }

  // Every buffer is checked before anything is taken: a request with a
  // buffer outside the memory fails with EFAULT and leaves the stream's or
  // the datagram's bytes queued.
  {
    const outside = memory.buffer.byteLength - 1;
    const [r, w] = PipeEnd.pair(kernel, false);
    const rfd = kernel.alloc(r), wfd = kernel.alloc(w);
    assert.equal(w.write(Uint8Array.of(1, 2)), 2);
    mem.setI32(0, rfd);
    iov(1024, [[4096, 2], [outside, 2]]);
    mem.setSize(8, 1024);
    mem.setSize(8 + S, 2);
    assert.equal(uv.imports.io(OP.RECVFROM, P(0), P(16 + 2 * S), P(512), P(160), 0n), -E.FAULT);
    assert.equal(r.nread(), 2);
    iov(1024, [[4096, 1], [8192, 1]]);
    assert.equal(uv.imports.io(OP.RECVFROM, P(0), P(16 + 2 * S), P(512), P(160), 0n), 0);
    assert.deepEqual([mem.u8[4096], mem.u8[8192]], [1, 2]);
    kernel.close(rfd);
    kernel.close(wfd);

    const d = {
      msgs: [Uint8Array.of(9, 8, 7)], refs: 0, release() {},
      nread() { return this.msgs[0]?.length ?? 0; },
      recvfrom(u8) {
        const m = this.msgs.shift();
        u8.set(m.subarray(0, u8.length));
        return { count: Math.min(u8.length, m.length), truncated: m.length > u8.length, addr: null };
      },
    };
    const fd = kernel.alloc(d);
    mem.setI32(0, fd);
    iov(1024, [[4096, 2], [outside, 2]]);
    assert.equal(uv.imports.io(OP.RECVFROM, P(0), P(16 + 2 * S), P(512), P(160), 0n), -E.FAULT);
    assert.equal(d.msgs.length, 1);
    kernel.close(fd);
    console.log(`ok ${width} a request with a buffer outside the memory takes nothing`);
  }
  uv.dispose();
}

// A pipe whose bytes a child process also reads (a FIFO at the host) is read
// with one host read per request, whatever the number of buffers, so the
// child cannot take bytes from the middle of a request.
for (const is64 of [false, true]) {
  const memory = new WebAssembly.Memory({ initial: 1 });
  const mem = new Memory(is64, () => memory);
  const kernel = new Kernel();
  const nsys = nodeSystem();
  const uv = uvHost({ mem, kernel, sys: nsys, is64 });
  const P = is64 ? BigInt : Number;
  const S = mem.S;
  const [r, w] = PipeEnd.pair(kernel, false);
  const rfd = kernel.alloc(r);
  kernel.alloc(w);
  await new Promise((resolve, reject) => {
    nsys.spawn(kernel, {
      file: '/bin/true', argv: ['true'], env: [], cwd: os.tmpdir(), cwdFd: null,
      stdio: [r, null, null], uid: null, gid: null, detached: false,
    }, (status) => { if (status !== 0) reject(new Error(`spawn: ${status}`)); },
    (code, sig) => (code === 0 && sig === 0 ? resolve() : reject(new Error(`child: ${code} ${sig}`))));
  });
  assert.ok(r.sharedInput, 'the pipe is shared with the child');
  const other = r.sharedInput.open();
  const taken = Buffer.alloc(1);
  assert.equal(w.write(Uint8Array.of(1, 2, 3, 4, 5, 6), true), 6);
  mem.setI32(0, rfd);
  [[4096, 2], [4104, 2]].forEach(([p, n], i) => { mem.setSize(1024 + 2 * i * S, p); mem.setSize(1024 + (2 * i + 1) * S, n); });
  mem.setSize(8, 1024);
  mem.setSize(8 + S, 2);
  const nfd = r.sharedInput.nfd;
  const { readSync, readvSync } = fs;
  let reads = 0;
  const race = () => { if (++reads === 1) readSync(other, taken, 0, 1, null); };
  fs.readSync = (...a) => { const n = readSync(...a); if (a[0] === nfd) race(); return n; };
  fs.readvSync = (...a) => { const n = readvSync(...a); if (a[0] === nfd) race(); return n; };
  try {
    assert.equal(uv.imports.io(OP.RECVFROM, P(0), P(16 + 2 * S), P(512), P(160), 0n), 0);
  } finally {
    Object.assign(fs, { readSync, readvSync });
    fs.closeSync(other);
  }
  assert.equal(reads, 1, 'one host read for the request');
  assert.equal(mem.u64(512), 4n);
  assert.deepEqual([...mem.bytes(4096, 2), ...mem.bytes(4104, 2), taken[0]], [1, 2, 3, 4, 5]);
  uv.dispose();
  kernel.closeAll();
  nsys.dispose();
  console.log(`ok ${is64 ? 64 : 32} a pipe shared with a child is read once per request`);
}

// Records written after the memory grows land in its new buffer.
for (const is64 of [false, true]) {
  const memory = is64 ? new WebAssembly.Memory({ initial: 1n, address: 'i64' }) : new WebAssembly.Memory({ initial: 1 });
  const mem = new Memory(is64, () => memory);
  mem.setU32(16, 7);
  memory.grow(is64 ? 1n : 1);
  mem.setU64(65536 + 8, 5n);
  mem.setSize(32, 9);
  assert.equal(new DataView(memory.buffer).getBigUint64(65536 + 8, true), 5n);
  assert.equal(mem.u32(16), 7);
  assert.equal(mem.size(32), 9);
  console.log(`ok ${is64 ? 64 : 32} records follow memory growth`);
}

// The preview1 imports `names` of a module at the given width, over the
// Node services with `dir` preopened as descriptor 3.
function preview1(is64, dir, names) {
  const leb = (n) => { const o = []; do { let b = n & 0x7f; n >>>= 7; if (n) b |= 0x80; o.push(b); } while (n); return o; };
  const str = (t) => [...leb(t.length), ...new TextEncoder().encode(t)];
  const imports = names.map((n) => [...str('wasi_snapshot_preview1'), ...str(is64 ? `${n}_wasm64` : n), 0, 0]);
  const body = [...leb(imports.length), ...imports.flat()];
  const module = new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0,
    1, 4, 1, 0x60, 0, 0, 2, ...leb(body.length), ...body]));
  const memory = is64 ? new WebAssembly.Memory({ initial: 2n, address: 'i64' }) : new WebAssembly.Memory({ initial: 2 });
  const mem = new Memory(is64, () => memory);
  const kernel = new Kernel();
  const nsys = nodeSystem();
  kernel.preopen('/', nsys.preopen(kernel, dir), 3);
  const f = wasi({ mem, kernel, sys: nsys, args: [], env: {} })(module);
  const call = Object.fromEntries(names.map((n) => [n, f[is64 ? `${n}_wasm64` : n]]));
  return { mem, call, P: is64 ? BigInt : Number, close: () => { kernel.closeAll(); nsys.dispose(); } };
}

// fd_readdir lists every entry once, in cookie order, through a buffer that
// cuts records, and gives each its inode number and type.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'host-io-'));
  const names = ['a', 'sub', 'link', Buffer.from([0x66, 0xff, 0x80]).toString('latin1')];
  for (let i = 0; i < 40; i++) names.push(`file-${i}`);
  try {
    for (const n of names) {
      const p = Buffer.from(path.join(dir, n), 'latin1');
      if (n === 'sub') fs.mkdirSync(p);
      else if (n === 'link') fs.symlinkSync('a', p);
      else fs.writeFileSync(p, 'x');
    }
    for (const is64 of [false, true]) {
      const { mem, call, P, close } = preview1(is64, dir, ['path_open', 'fd_readdir', 'fd_close']);
      mem.u8[0] = 0x2e;
      assert.equal(call.path_open(P(3), 1, P(0), P(1), 2, 1n << 14n, 1n << 14n, 0, P(8)), 0);
      const fd = mem.u32(8);
      for (const size of [37, 4096]) {
        const seen = [];
        let cookie = 0n;
        for (let rounds = 0; rounds < 1000; rounds++) {
          assert.equal(call.fd_readdir(P(fd), P(1024), P(size), cookie, P(16)), 0);
          const used = mem.size(16);
          let p = 1024;
          while (p + 24 <= 1024 + used) {
            const len = mem.u32(p + 16);
            if (p + 24 + len > 1024 + used) break;
            const name = Buffer.from(mem.bytes(p + 24, len)).toString('latin1');
            const st = fs.lstatSync(Buffer.from(path.join(dir, name), 'latin1'), { bigint: true });
            assert.equal(mem.u64(p + 8), st.ino, name);
            const type = st.isDirectory() ? 3 : st.isSymbolicLink() ? 7 : 4;
            assert.equal(mem.u8[p + 20], type, name);
            assert.deepEqual([...mem.bytes(p + 21, 3)], [0, 0, 0]);
            seen.push(name);
            cookie = mem.u64(p);
            p += 24 + len;
          }
          if (used < size) break;
        }
        assert.deepEqual(seen.slice(0, 2), ['.', '..']);
        assert.deepEqual(seen.slice(2).sort(), [...names].sort());
      }
      call.fd_close(P(fd));
      close();
      console.log(`ok ${is64 ? 64 : 32} fd_readdir lists every entry through a short buffer`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// A wait for a deadline beyond what one timer can hold sleeps, rather than
// waking at once (timers longer than 2^31 - 1 ms fire after 1 ms).
{
  const kernel = new Kernel();
  const clock = { monotonicNs: () => process.hrtime.bigint() };
  const warnings = [];
  const warn = (w) => warnings.push(w.name);
  process.on('warning', warn);
  let wakeups = 0;
  const waiting = (async () => {
    while (!kernel.closed) {
      await kernel.untilDeadline(clock.monotonicNs() + 30n * 86400n * 10n ** 9n, clock);
      wakeups++;
    }
  })();
  await new Promise((resolve) => setTimeout(resolve, 100));
  kernel.notify();
  await new Promise((resolve) => setImmediate(resolve));
  process.off('warning', warn);
  assert.equal(wakeups, 1, 'only the notification ends the wait');
  assert.deepEqual(warnings, []);
  kernel.closed = true;
  kernel.notify();
  await waiting;
  console.log('ok a wait for a distant deadline sleeps');
}
