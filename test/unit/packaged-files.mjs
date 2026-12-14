// This file is a part of Julia. License is MIT: https://julialang.org/license

// Files added to the MemFS from views of a larger buffer (a package's part,
// a tar archive) share its bytes until they change: no write, truncation or
// growth reaches the buffer or another file. A package's file ranges are
// checked against its parts before any part is read.

import assert from 'node:assert/strict';
import { MemFS, constants as C } from '../../memfs.mjs';
import { packagedFiles } from '../../web-carriers.mjs';

const text = (b) => new TextDecoder().decode(b);
const read = (fs, path) => {
  const fd = fs.openSync(path, C.O_RDONLY);
  const b = new Uint8Array(fs.fstatSync(fd).size);
  fs.readSync(fd, b, 0, b.length, 0);
  fs.closeSync(fd);
  return text(b);
};

for (const layout of ['adjacent', 'overlapping']) {
  const fresh = () => {
    const part = new TextEncoder().encode('packaged file');
    const fs = new MemFS();
    fs.addFile('/a', part.subarray(0, 5));
    fs.addFile('/b', layout === 'adjacent' ? part.subarray(5, 8) : part.subarray(3, 8));
    fs.addFile('/c', part.subarray(8, 13));
    return { part, fs, b: layout === 'adjacent' ? 'ged' : 'kaged' };
  };
  const steps = {
    'a write in place': (fs) => {
      const fd = fs.openSync('/a', C.O_RDWR);
      fs.writeSync(fd, Uint8Array.of(90), 0, 1, 3);
      fs.closeSync(fd);
      return 'pacZa';
    },
    'a truncation': (fs) => {
      const fd = fs.openSync('/a', C.O_RDWR);
      fs.ftruncateSync(fd, 2);
      fs.closeSync(fd);
      return 'pa';
    },
    'an open that truncates': (fs) => { fs.closeSync(fs.openSync('/a', C.O_RDWR | C.O_TRUNC)); return ''; },
    'growth': (fs) => {
      const fd = fs.openSync('/a', C.O_RDWR);
      fs.writeSync(fd, Uint8Array.of(88), 0, 1, 5);
      fs.closeSync(fd);
      return 'packaX';
    },
  };
  for (const [name, step] of Object.entries(steps)) {
    const { part, fs, b } = fresh();
    const a = step(fs);
    assert.equal(read(fs, '/a'), a, name);
    assert.equal(text(part), 'packaged file', `${name} leaves the part`);
    assert.equal(read(fs, '/b'), b, `${name} leaves the next file`);
    assert.equal(read(fs, '/c'), ' file', name);
    console.log(`ok ${layout} views: ${name} changes only its file`);
  }
}

// Ranges outside their part, or of a part that is not there, are refused.
{
  const pkg = { parts: [{ length: 13 }, { length: 4 }] };
  const bytes = [new TextEncoder().encode('packaged file'), Uint8Array.of(1, 2, 3, 4)];
  const parts = (i) => Promise.resolve(bytes[i]);
  const files = packagedFiles({ ...pkg, files: [['/a', 0, 0, 5], ['/b', 0, 3, 5], ['/c', 1, 0, 4], ['/d', 0, 13, 0]] }, parts);
  assert.deepEqual(await Promise.all(files.map(async (f) => [f.path, [...await f.bytes()]])), [
    ['/a', [...new TextEncoder().encode('packa')]], ['/b', [...new TextEncoder().encode('kaged')]],
    ['/c', [1, 2, 3, 4]], ['/d', []]]);
  for (const bad of [['/x', 0, 10, 4], ['/x', 1, 1, 4], ['/x', 2, 0, 1], ['/x', 0, -1, 2], ['/x', 0, 0.5, 2],
    ['/x', 0, 0, 2 ** 53], ['/x', '0', 0, 1], ['/x', 0, 0]])
    assert.throws(() => packagedFiles({ ...pkg, files: [bad] }, parts), /outside|part/, JSON.stringify(bad));
  console.log('ok file ranges outside their part are refused');
}
