// This file is a part of Julia. License is MIT: https://julialang.org/license

// Every browser case expands (web/cases.mjs) at each width it names to a module, its
// arguments and steps, with nothing left to substitute but the page's {origin}.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { loadCase } from '../web/cases.mjs';

const dir = new URL('../web/cases/', import.meta.url);
const read = async (u) => readFileSync(u, 'utf8');
for (const file of readdirSync(dir).filter((f) => f.endsWith('.json') && !f.startsWith('_'))) {
  test(`browser case ${file}`, async () => {
    const text = readFileSync(new URL(file, dir), 'utf8');
    for (const width of text.includes('{width}') ? ['32', '64'] : ['64']) {
      const kase = await loadCase(new URL(file, dir), width, read);
      assert.equal(typeof kase.config.module, 'string');
      assert.ok(Array.isArray(kase.config.args));
      assert.ok(Array.isArray(kase.steps) && kase.steps.length > 0);
      const left = JSON.stringify(kase).match(/\{(?!origin\})[A-Za-z_]\w*\}/g);
      assert.equal(left, null, `width ${width}: ${left}`);
    }
  });
}
