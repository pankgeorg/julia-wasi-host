import { readFileSync, writeFileSync } from 'node:fs';
import { contract } from '../abi.mjs';

const file = process.argv[2];
const text = readFileSync(file, 'utf8').trim();
const expected = JSON.parse(text);
if (process.argv[3] === '--update') {
  const abi = new URL('../abi.mjs', import.meta.url);
  writeFileSync(abi, readFileSync(abi, 'utf8').replace(/export const contract = [\s\S]*?\n};/,
    () => 'export const contract = ' + text + ';'));
} else if (contract.version !== expected.version) {
  throw Error('WASI host contract version ' + contract.version + ', expected ' + expected.version);
}
