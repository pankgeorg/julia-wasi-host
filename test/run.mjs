// This file is a part of Julia. License is MIT: https://julialang.org/license

// Runs this repository's tests (TESTS.md):
//   node test/run.mjs [--list] [--width=32|64] [--slow] [--work=DIR] [FILTER...]
// A test runs when its name contains a FILTER, its area is one, or its script names
// one (a path such as julia/mmap.jl); all run when none is given. A FILTER that
// selects nothing is an error. A selected test whose needs are not met is reported
// skipped, with what is missing. --list prints the selection and runs nothing.
// WORK is a new directory under the system's temporary directory unless --work or
// WORK names one; a new one is removed when every test passes.

import { describe, test } from 'node:test';
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { NEEDS, TESTS, buildFixtures, context, runTest, slug } from './lib/runner.mjs';

const options = { widths: ['32', '64'], slow: false, list: false, work: null, filters: [] };
for (const arg of process.argv.slice(2)) {
  if (arg === '--list') options.list = true;
  else if (arg === '--slow') options.slow = true;
  else if (/^--width=(32|64)$/.test(arg)) options.widths = [arg.slice(8)];
  else if (arg.startsWith('--work=')) options.work = resolve(arg.slice(7));
  else if (arg.startsWith('-')) { console.error(`unknown option ${arg}`); process.exit(2); }
  else options.filters.push(arg);
}
options.work ??= process.env.WORK && resolve(process.env.WORK);

const areas = [];
for (const file of readdirSync(join(TESTS, 'areas')).filter((f) => f.endsWith('.mjs')).sort()) {
  const area = file.slice(0, -4);
  const { default: tests } = await import(pathToFileURL(join(TESTS, 'areas', file)));
  areas.push({ area, tests: tests.map((x) => ({ ...x, area })) });
}
const widthsOf = (x) => (x.widths === true ? ['32', '64'] : x.widths || [undefined]);
const names = new Set();
for (const { tests } of areas) for (const x of tests) for (const w of widthsOf(x)) {
  const key = `${x.name} ${w}`;
  if (names.has(key)) throw new Error(`two tests are named ${x.name}`);
  names.add(key);
}

const script = (x) => (typeof x.sh === 'string' ? x.sh : '');
const picks = (f, x, name) => name.includes(f) || x.area === f || script(x).includes(f.replace(/^test\//, ''));
const selected = (x, name) => !options.filters.length || options.filters.some((f) => picks(f, x, name));
const missing = (x, width) => {
  if (x.slow && !options.slow) return 'slow (run with --slow)';
  const why = (x.needs ?? []).map((n) => NEEDS[n](width)).filter(Boolean);
  return why.length ? why.join('; ') : undefined;
};
const plan = [];
for (const { area, tests } of areas) for (const x of tests.filter((x) => !x.widths)) {
  if (selected(x, x.name)) plan.push({ x, width: undefined, name: x.name, area });
}
for (const width of options.widths) for (const { area, tests } of areas) for (const x of tests.filter((x) => widthsOf(x).includes(width))) {
  const name = `${x.name} wasm${width}`;
  if (selected(x, name)) plan.push({ x, width, name, area });
}

const unmatched = options.filters.filter((f) => !plan.some((p) => picks(f, p.x, p.name)));
if (unmatched.length) {
  console.error(`no test matches ${unmatched.map((f) => JSON.stringify(f)).join(', ')} (./check --list shows them all)`);
  process.exit(2);
}

if (options.list) {
  for (const p of plan) {
    const why = missing(p.x, p.width);
    console.log(`${p.area.padEnd(9)} ${p.name}${why ? `   [skipped: ${why}]` : ''}`);
  }
  process.exit(0);
}

if (!options.work) {
  options.work = mkdtempSync(join(tmpdir(), 'wht-'));
  process.on('exit', (code) => {
    if (code === 0 && !process.exitCode) rmSync(options.work, { recursive: true, force: true });
    else console.error(`work directory, with every test's log: ${options.work}`);
  });
}
// Bundles of an install's share/julia are made once per run, never taken from an earlier one.
for (const f of ['julia-share.tar', 'jit-share.tar']) rmSync(join(options.work, f), { force: true });
mkdirSync(join(options.work, 'logs'), { recursive: true });
const broken = {};
for (const width of options.widths) {
  const want = [...new Set(plan.filter((p) => p.width === width && !missing(p.x, width)).flatMap((p) => p.x.fixtures ?? []))];
  if (!want.length) continue;
  describe(`fixtures wasm${width}`, () => {
    test(`build ${want.length} fixtures wasm${width}`, { timeout: 7200_000 }, async () => {
      rmSync(join(options.work, `wasm${width}`), { recursive: true, force: true });
      broken[width] = await buildFixtures(want, width, options, join(options.work, 'logs', `fixtures-${width}.log`));
      if (broken[width].length) throw new Error(`not built: ${broken[width].join(' ')} (log: ${join(options.work, 'logs', `fixtures-${width}.log`)})`);
    });
  });
}
const groups = [];
for (const p of plan) {
  const label = p.width ? `${p.area} wasm${p.width}` : p.area;
  if (groups.at(-1)?.label !== label) groups.push({ label, items: [] });
  groups.at(-1).items.push(p);
}
for (const { label, items } of groups) describe(label, () => {
  for (const p of items) {
    test(p.name, { skip: missing(p.x, p.width), timeout: ((p.x.timeout ?? 120) + 30) * 1000 }, async () => {
      const lost = (p.x.fixtures ?? []).filter((f) => (broken[p.width] ?? []).includes(f));
      if (lost.length) throw new Error(`fixture not built: ${lost.join(' ')}`);
      await runTest(p.x, context(options, p.width, p.x, plan.indexOf(p)), join(options.work, 'logs', slug(p.name) + '.log'));
    });
  }
});
