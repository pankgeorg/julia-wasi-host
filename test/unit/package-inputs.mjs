import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { directory } from '../../pkgimage-builder/inputs.mjs';
import { snapshot } from '../../pkgimage-builder/sources.mjs';
import { registry } from '../../pkgimage-registry.mjs';
import { recipeFor, recipeFiles } from '../../pkgimage-builder/release.mjs';
import { signer } from '../../pkgimage-service/index.mjs';
import { verifyIndex } from '../../pkgimage-fetch.mjs';

for (const entry of registry) {
  const { tree, source } = snapshot(directory(entry));
  assert.equal(tree, entry.tree, entry.name);
  assert.equal(source, entry.source, entry.name);
}
assert(recipeFiles.every(path => !path.split('/').includes('test')));
const runtime = recipeFor([]);
const request = registry[0].source;
const service = signer(generateKeyPairSync('ed25519').privateKey);
const manifest = { length: 1, sha256: registry[0].workload };
const index = service.issue({ runtime, request, manifest, generation: 1 });
const publicKey = service.spki.toString('base64');
await verifyIndex(index, publicKey, runtime, request);
await assert.rejects(verifyIndex({ ...index, generation: 2 }, publicKey, runtime, request), /signature/);
console.log('package sources, recipe, service and client agree');
