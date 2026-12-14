// Merges V8 coverage dumps (NODE_V8_COVERAGE directories, or JSON files of
// Profiler.takePreciseCoverage results) into line and block coverage of this
// repository's modules.
//   node tools/coverage.mjs [--root=CHECKOUT] [--also=COPY]... [--json=OUT] [--uncovered] DIR...
// --also names a directory with copies of the modules, such as an installed
// share/wasi-host; a copy whose text differs from the checkout's is left out.
// A line counts when the innermost V8 range holding its first non-blank
// character ran. A block is a non-function range V8 reported in any process;
// it counts when it ran in at least one.
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

let root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const options = { json: null, uncovered: false };
const copies = [];
const inputs = [];
for (const arg of process.argv.slice(2)) {
  if (arg.startsWith('--json=')) options.json = arg.slice(7);
  else if (arg === '--uncovered') options.uncovered = true;
  else if (arg.startsWith('--root=')) root = resolve(arg.slice(7));
  else if (arg.startsWith('--also=')) copies.push(resolve(arg.slice(7)));
  else inputs.push(arg);
}
if (!inputs.length) {
  console.error('usage: node tools/coverage.mjs [--root=CHECKOUT] [--also=COPY]... [--json=OUT] [--uncovered] DIR...');
  process.exit(2);
}

function* dumps(path) {
  if (statSync(path).isDirectory()) {
    for (const name of readdirSync(path).sort()) yield* dumps(join(path, name));
  } else if (path.endsWith('.json')) {
    const data = JSON.parse(readFileSync(path, 'utf8'));
    if (Array.isArray(data)) for (const sample of data) yield sample.result ?? sample;
    else yield data.result ?? data;
  }
}

// Repository modules by path; tests and fixtures are not measured.
function source(url) {
  let path;
  if (url.startsWith('file://')) path = fileURLToPath(url);
  else {
    const match = /^https?:\/\/[^/]+\/h\/(.*)$/.exec(url);
    if (!match) return null;
    path = join(root, decodeURIComponent(match[1].split('?')[0]));
  }
  for (const dir of [root, ...copies]) {
    const name = relative(dir, path);
    if (name.startsWith('..') || !name.endsWith('.mjs') || /^(test|tools)\//.test(name)) continue;
    if (dir !== root && !same(name, path)) return null;
    return name;
  }
  return null;
}

const differs = new Set();
function same(name, path) {
  let equal = false;
  try { equal = readFileSync(path, 'utf8') === readFileSync(join(root, name), 'utf8'); } catch {}
  if (!equal && !differs.has(path)) {
    differs.add(path);
    console.error(`left out: ${path} is not the checkout's ${name}`);
  }
  return equal;
}

// Counts of the innermost range at each offset; V8 ranges nest, and offsets
// arrive sorted.
function countsAt(ranges, offsets) {
  const sorted = ranges.slice().sort((a, b) => a.startOffset - b.startOffset || b.endOffset - a.endOffset);
  const counts = [];
  const stack = [];
  let next = 0;
  for (const offset of offsets) {
    while (next < sorted.length && sorted[next].startOffset <= offset) {
      while (stack.length && stack[stack.length - 1].endOffset <= sorted[next].startOffset) stack.pop();
      stack.push(sorted[next++]);
    }
    while (stack.length && stack[stack.length - 1].endOffset <= offset) stack.pop();
    counts.push(stack.length ? stack[stack.length - 1].count : 0);
  }
  return counts;
}

const files = new Map();
function file(name) {
  let f = files.get(name);
  if (!f) {
    const text = readFileSync(join(root, name), 'utf8');
    const lines = [];
    let offset = 0;
    for (const line of text.split('\n')) {
      const first = line.search(/\S/);
      const code = first >= 0 && !/^\s*(\/\/|\*|\/\*)/.test(line) && !/^\s*[}\])]*[;,]?\s*$/.test(line);
      lines.push(code ? offset + first : -1);
      offset += line.length + 1;
    }
    f = { name, lines, hits: new Array(lines.length).fill(0), seen: false, dumps: [], blocks: new Map() };
    files.set(name, f);
  }
  return f;
}

for (const input of inputs) {
  for (const scripts of dumps(input)) {
    if (!Array.isArray(scripts)) continue;
    for (const script of scripts) {
      const name = source(script.url);
      if (!name) continue;
      const f = file(name);
      f.seen = true;
      const ranges = script.functions.flatMap(fn => fn.ranges);
      const code = f.lines.map((o, i) => [o, i]).filter(([o]) => o >= 0);
      countsAt(ranges, code.map(([o]) => o)).forEach((c, k) => { if (c > 0) f.hits[code[k][1]] += 1; });
      f.dumps.push(ranges);
      for (const fn of script.functions) {
        for (const r of fn.ranges.slice(1)) f.blocks.set(r.startOffset + ':' + r.endOffset, r.startOffset);
      }
    }
  }
}

// Blocks V8 left out of one dump ran as often as their parent there; an
// unreported block that ran in another dump is counted through that dump.
const modules = readdirSync(root).filter(n => n.endsWith('.mjs')).concat(
  ['pkgimage-builder', 'pkgimage-service'].flatMap(d =>
    readdirSync(join(root, d)).filter(n => n.endsWith('.mjs') && !n.startsWith('check')).map(n => d + '/' + n)));
const rows = [];
let total = { lines: 0, hit: 0, blocks: 0, ran: 0 };
for (const name of modules.sort()) {
  const f = file(name);
  const lines = f.lines.filter(o => o >= 0).length;
  const hit = f.hits.filter((h, i) => f.lines[i] >= 0 && h > 0).length;
  const starts = [...new Set(f.blocks.values())].sort((a, b) => a - b);
  const ranAt = new Set();
  for (const ranges of f.dumps) {
    countsAt(ranges, starts).forEach((c, k) => { if (c > 0) ranAt.add(starts[k]); });
  }
  const blocks = f.blocks.size;
  const ran = [...f.blocks.values()].filter(start => ranAt.has(start)).length;
  total.lines += lines; total.hit += hit; total.blocks += blocks; total.ran += ran;
  const uncovered = f.lines.map((o, i) => (o >= 0 && !f.hits[i] ? i + 1 : 0)).filter(Boolean);
  rows.push({ name, loaded: f.seen, lines, hit, blocks, ran, uncovered });
}
const pct = (a, b) => (b ? (100 * a / b).toFixed(1) : '-').padStart(5);
console.log('module'.padEnd(36), 'lines'.padStart(6), 'hit'.padStart(6), '  line%', 'blocks'.padStart(7), '   ran', ' block%');
for (const r of rows) {
  console.log(r.name.padEnd(36), String(r.lines).padStart(6), String(r.hit).padStart(6), '  ' + pct(r.hit, r.lines),
    String(r.blocks).padStart(7), String(r.ran).padStart(6), '  ' + pct(r.ran, r.blocks), r.loaded ? '' : ' (not loaded)');
  if (options.uncovered && r.uncovered.length) console.log('  uncovered lines:', compress(r.uncovered));
}
console.log('total'.padEnd(36), String(total.lines).padStart(6), String(total.hit).padStart(6), '  ' + pct(total.hit, total.lines),
  String(total.blocks).padStart(7), String(total.ran).padStart(6), '  ' + pct(total.ran, total.blocks));
if (options.json) writeFileSync(options.json, JSON.stringify({ total, rows }, null, 1));

function compress(list) {
  const out = [];
  for (let i = 0; i < list.length; i++) {
    let j = i;
    while (j + 1 < list.length && list[j + 1] === list[j] + 1) j++;
    out.push(i === j ? String(list[i]) : list[i] + '-' + list[j]);
    i = j;
  }
  return out.join(',');
}
