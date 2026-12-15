// This file is a part of Julia. License is MIT: https://julialang.org/license

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { E } from '../../kernel.mjs';
import { MemFS } from '../../memfs.mjs';
import { webSystem } from '../../web.mjs';

test('browser directory watches deliver byte names and observe committed renames', (t) => {
  const fs = new MemFS();
  fs.mkdirSync('/src');
  fs.mkdirSync('/tmp');
  fs.mkdirSync('/src/nested');
  const fd = fs.openSync('/src/a', 'w');
  const web = webSystem({ fs });
  t.after(() => web.dispose());
  const events = [];
  const watch = web.watch('/src', false, (status, event, name) => {
    assert.equal(status, 0);
    events.push([event, [...name]]);
    if (event === 1 && name[0] === 97) {
      assert.throws(() => fs.statSync('/tmp/new'), { code: 'ENOENT' });
      assert.equal(fs.statSync('/src/a').size, 3);
    }
  });
  assert.equal(web.watch('/src', true, () => {}), -E.NOSYS);
  fs.writeSync(fd, 'x');
  assert.deepEqual(events.splice(0), [[2, [97]]]);

  const tmp = fs.openSync('/tmp/new', 'w');
  fs.writeSync(tmp, 'new');
  fs.closeSync(tmp);
  fs.renameSync('/tmp/new', '/src/a');
  assert.deepEqual(events.splice(0), [[1, [97]]]);
  fs.writeSync(fd, 'y');
  assert.deepEqual(events.splice(0), []);

  const raw = Uint8Array.of(47, 115, 114, 99, 47, 255);
  fs.closeSync(fs.openSync(raw, 'w'));
  fs.unlinkSync(raw);
  fs.closeSync(fs.openSync('/src/nested/child', 'w'));
  assert.deepEqual(events.splice(0), [[1, [255]], [1, [255]]]);
  watch.close();
  fs.closeSync(fs.openSync('/src/after-close', 'w'));
  fs.closeSync(fd);
  assert.deepEqual(events, []);
});

test('hard-link creation only notifies the destination directory', () => {
  const fs = new MemFS();
  fs.mkdirSync('/src');
  fs.mkdirSync('/tmp');
  fs.closeSync(fs.openSync('/src/a', 'w'));
  const events = [];
  const watch = fs.watchPath('/src', (...event) => events.push(event));
  fs.linkSync('/src/a', '/tmp/alias');
  assert.deepEqual(events.splice(0), []);
  fs.linkSync('/src/a', '/src/b');
  assert.deepEqual(events, [[1, 'b']]);
  watch.close();
});

test('directory events use the operated hard-link entry', () => {
  const fs = new MemFS();
  fs.mkdirSync('/src');
  fs.mkdirSync('/tmp');
  const original = fs.openSync('/src/a', 'w');
  fs.linkSync('/src/a', '/tmp/alias');
  fs.linkSync('/src/a', '/src/b');
  const events = [];
  const fileEvents = [];
  const watch = fs.watchPath('/src', (...event) => events.push(event));
  const fileWatch = fs.watchPath('/src/a', (...event) => fileEvents.push(event));
  const outside = fs.openSync('/tmp/alias', 'w');
  fs.writeSync(outside, 'x');
  fs.ftruncateSync(outside, 2);
  fs.chmodSync('/tmp/alias', 0o600);
  assert.deepEqual(events.splice(0), []);
  assert.deepEqual(fileEvents.splice(0), Array.from({ length: 4 }, () => [2, 'a']));
  const inside = fs.openSync('/src/b', 'r+');
  fs.writeSync(inside, 'y');
  fs.fchmodSync(inside, 0o644);
  fs.chownSync('/src/b', 1, 2);
  fs.utimesSync('/src/b', 1, 2);
  assert.deepEqual(events.splice(0), Array.from({ length: 4 }, () => [2, 'b']));
  fs.renameSync('/tmp/alias', '/src/moved');
  fs.writeSync(outside, 'z');
  assert.deepEqual(events.splice(0), [[1, 'moved'], [2, 'moved']]);
  fs.renameSync('/src/moved', '/tmp/alias');
  fs.writeSync(outside, 'w');
  assert.deepEqual(events.splice(0), [[1, 'moved']]);
  fs.unlinkSync('/src/a');
  fs.linkSync('/src/b', '/src/a');
  fs.writeSync(original, 'z');
  assert.deepEqual(events.splice(0), [[1, 'a'], [1, 'a']]);
  fileWatch.close();
  watch.close();
  for (const fd of [outside, original, inside]) fs.closeSync(fd);
});

test('a watch reopened during a link callback leaves no child listener', () => {
  const fs = new MemFS();
  fs.mkdirSync('/src');
  fs.closeSync(fs.openSync('/src/a', 'w'));
  let replacement;
  const old = fs.watchPath('/src', () => {
    old.close();
    replacement = fs.watchPath('/src', () => {});
  });
  fs.linkSync('/src/a', '/src/b');
  assert.ok(replacement);
  replacement.close();
  const events = [];
  const next = fs.watchPath('/src', (...event) => events.push(event));
  const fd = fs.openSync('/src/b', 'r+');
  fs.writeSync(fd, 'x');
  fs.closeSync(fd);
  next.close();
  assert.equal(events.filter(([, name]) => name === 'b').length, 1);
  assert.deepEqual(events, [[2, 'b']]);
});

test('a listener reopened during delivery starts with the next event', () => {
  const fs = new MemFS();
  fs.mkdirSync('/src');
  const events = [];
  let replacement;
  const old = fs.watchPath('/src', (...event) => {
    events.push(['old', ...event]);
    old.close();
    replacement = fs.watchPath('/src', (...later) => events.push(['replacement', ...later]));
  });
  const keeper = fs.watchPath('/src', (...event) => events.push(['keeper', ...event]));
  fs.closeSync(fs.openSync('/src/a', 'w'));
  assert.deepEqual(events.splice(0), [['old', 1, 'a'], ['keeper', 1, 'a']]);
  fs.unlinkSync('/src/a');
  assert.deepEqual(events, [['keeper', 1, 'a'], ['replacement', 1, 'a']]);
  replacement.close();
  keeper.close();
});
