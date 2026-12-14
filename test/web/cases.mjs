// This file is a part of Julia. License is MIT: https://julialang.org/license

// A browser case is JSON: {extends, vars, config, steps}. `extends` names another case
// in the same directory, whose expanded config is the base: each key of the case's
// config replaces the base's, except `files`, which add to the base's (the case's entry
// wins for the same path), and `env`, which merges with the base's. A null removes
// what the base sets, a key of config or a variable of env. Without steps of its own
// a case takes the base's. In the text of a case, {width} is the memory width it runs
// at (32 or 64) and {NAME} is vars[width][NAME]. A case's variants ({NAME: {config,
// steps}}) extend the case the same way; FILE.NAME names one.

export async function loadCase(url, width, read, variant) {
  const text = await read(url);
  const raw = JSON.parse(text);
  const vars = { width, ...(raw.vars?.[width] ?? {}) };
  const kase = JSON.parse(text.replace(/\{(\w+)\}/g, (m, name) => (name in vars ? String(vars[name]) : m)));
  const base = kase.extends ? await loadCase(new URL(kase.extends + '.json', url), width, read) : { config: {} };
  const own = { config: merge(base.config, kase.config ?? {}), steps: kase.steps ?? base.steps };
  if (variant == null) return own;
  const v = kase.variants?.[variant];
  if (!v) throw new Error(`${url} has no variant ${variant}`);
  return { config: merge(own.config, v.config ?? {}), steps: v.steps ?? own.steps };
}

function merge(base, over) {
  const config = { ...base, ...over };
  if (over.env) {
    config.env = { ...base.env, ...over.env };
    for (const [k, v] of Object.entries(config.env)) if (v === null) delete config.env[k];
  }
  for (const [k, v] of Object.entries(config)) if (v === null) delete config[k];
  if (over.files) {
    const paths = new Set(over.files.map((f) => f.path));
    config.files = [...(base.files ?? []).filter((f) => !paths.has(f.path)), ...over.files];
  }
  return config;
}
