import assert from 'node:assert/strict';
import { readFileSync as read } from 'node:fs';
import { join } from 'node:path';
import { contract, OP, pointerBits, validWidth } from '../abi.mjs';
import { memoryIs64 } from '../instance.mjs';
import { Memory } from '../kernel.mjs';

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
  const code = read(new URL('../' + name, import.meta.url), 'utf8');
  for (const [, path] of code.matchAll(/from ['"]\.\/([^'"]+\.mjs)['"]/g)) visit(path);
}
visit('run.mjs');
assert.deepEqual([...inputs].sort(), read(new URL('../node-inputs', import.meta.url), 'utf8').trim().split('\n'));
if (process.env.INSTALL) {
  const bytes = read(join(process.env.INSTALL, 'bin/julia.wasm'));
  const module = new WebAssembly.Module(bytes);
  assert(validWidth(pointerBits(memoryIs64(bytes))));
  const imports = WebAssembly.Module.imports(module).filter(i => i.module !== expected.preview1);
  assert.deepEqual(imports.map(i => i.name).sort(), Object.keys(expected.imports).sort());
  assert(imports.every(i => i.module === expected.module));
  const names = new Set(WebAssembly.Module.exports(module).map(e => e.name));
  for (const name of expected.commandExports) assert(names.has(name), name);
  if (names.has('__indirect_function_table'))
    for (const name of expected.compilerExports) assert(names.has(name), name);
}
console.log('WASI host contract', contract.version, 'ok');
