import assert from 'node:assert/strict';
import { readFileSync as read } from 'node:fs';
import { join } from 'node:path';
import { contract, OP, pointerBits, validWidth } from '../../abi.mjs';
import { memoryIs64 } from '../../instance.mjs';
import { Memory } from '../../kernel.mjs';

const source = process.env.JULIA_SOURCE;
const expected = JSON.parse(read(join(source, 'cli/wasm-host.json')));
assert.deepEqual(contract, expected);
assert.equal(new Set(Object.values(OP)).size, Object.keys(OP).length);
for (const bits of expected.pointerBits) {
  assert(validWidth(bits));
  assert.equal(pointerBits(bits === 64), bits);
  assert.equal(new Memory(bits === 64, () => null).S, bits / 8);
}
assert(!validWidth(16));
assert.throws(() => pointerBits(null));
const inputs = new Set();
function visit(name) {
  if (inputs.has(name)) return;
  inputs.add(name);
  const code = read(new URL('../../' + name, import.meta.url), 'utf8');
  for (const [, path] of code.matchAll(/from ['"]\.\/([^'"]+\.mjs)['"]/g)) visit(path);
}
visit('run.mjs');
assert.deepEqual([...inputs].sort(), read(new URL('../../node-inputs', import.meta.url), 'utf8').trim().split('\n'));
if (process.env.WASI_LIBUV_HEADER) {
  const header = read(process.env.WASI_LIBUV_HEADER, 'utf8');
  const ops = [...header.matchAll(/UV__WASI_OP_(\w+)\s*=\s*(\d+)/g)];
  assert(ops.length);
  for (const [, name, number] of ops) assert.equal(OP[name], Number(number), name);
}

// The command imports only functions. Check their declared types before JS coercion.
function signatures(bytes, bits) {
  let pos = 8;
  function u32() {
    let n = 0, shift = 0;
    for (;;) {
      const b = bytes[pos++];
      n += (b & 127) * 2 ** shift;
      if (!(b & 128)) return n;
      shift += 7;
    }
  }
  function name() {
    const n = u32();
    return bytes.toString('utf8', pos, pos += n);
  }
  function vector() {
    return Array.from({ length: u32() }, () => bytes[pos++]);
  }
  const types = [];
  while (pos < bytes.length) {
    const id = bytes[pos++], size = u32(), end = pos + size;
    if (id === 1) {
      for (let count = u32(); count; --count) {
        assert.equal(bytes[pos++], 0x60);
        types.push([vector(), vector()]);
      }
    } else if (id === 2) {
      for (let count = u32(); count; --count) {
        const module = name(), field = name();
        assert.equal(bytes[pos++], 0);
        const [args, results] = types[u32()];
        if (module === expected.preview1) continue;
        const type = n => ({ 127: 'i32', 126: 'i64' })[n];
        const signature = '(' + args.map(type).join(',') + ')->' + (results.map(type).join(',') || '()');
        assert.equal(signature, expected.imports[field].replaceAll('P', 'i' + bits), field);
      }
      return;
    }
    pos = end;
  }
  assert.fail('missing import section');
}

if (process.env.INSTALL) {
  const bytes = read(join(process.env.INSTALL, 'bin/julia.wasm'));
  const module = new WebAssembly.Module(bytes);
  signatures(bytes, pointerBits(memoryIs64(bytes)));
  const imports = WebAssembly.Module.imports(module).filter(i => i.module !== expected.preview1);
  assert.deepEqual(imports.map(i => i.name).sort(), Object.keys(expected.imports).sort());
  assert(imports.every(i => i.module === expected.module));
  const names = new Set(WebAssembly.Module.exports(module).map(e => e.name));
  for (const name of expected.commandExports) assert(names.has(name), name);
  if (names.has('__indirect_function_table'))
    for (const name of expected.compilerExports) assert(names.has(name), name);
}
console.log('WASI host contract', contract.version, 'ok');
