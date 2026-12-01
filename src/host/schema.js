/**
 * Preset loading, schema validation and metric catalog.
 *
 * A schema is user data that the Agent must not author: it is either produced
 * from a shipped preset at init time or edited by a human. Everything read from
 * it is validated here before any runner or extractor touches it.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ErrorCode, MilestoneError } from '../shared/errors.js';
import { compileAll, compileExpression } from './formula.js';
import { canonicalJson, sha256 } from './fsutil.js';
import { normalizeDeviceDeclarations } from './devices.js';

const PRESET_ROOT = fileURLToPath(new URL('../../presets/', import.meta.url));
const GOALS = new Set(['minimize', 'maximize', 'none']);
const EXTRACTOR_TYPES = new Set(['regex', 'jsonpath', 'csv']);
const NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

export const SCHEMA_VERSION = 1;

/** @returns {Promise<{ name: string, title: string, description: string }[]>} */
export async function listPresets(fs) {
  const entries = await fs.readdir(PRESET_ROOT, { withFileTypes: true });
  const presets = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
    const file = path.join(PRESET_ROOT, entry.name);
    const parsed = JSON.parse(await fs.readFile(file, 'utf8'));
    presets.push({
      name: parsed.preset,
      title: parsed.title ?? parsed.preset,
      description: parsed.description ?? '',
    });
  }
  return presets.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * @param {import('node:fs/promises')} fs
 * @param {string} name
 */
export async function loadPreset(fs, name) {
  if (!/^[a-z0-9_]+$/.test(name)) {
    throw new MilestoneError(ErrorCode.UNKNOWN_PRESET, `Invalid preset name '${name}'`);
  }
  const file = path.join(PRESET_ROOT, `${name}.json`);
  let text;
  try {
    text = await fs.readFile(file, 'utf8');
  } catch {
    const available = (await listPresets(fs)).map((preset) => preset.name);
    throw new MilestoneError(ErrorCode.UNKNOWN_PRESET, `Unknown preset '${name}'`, { available });
  }
  return { definition: JSON.parse(text), presetDir: PRESET_ROOT };
}

/**
 * Build the project schema from a preset, applying caller overrides.
 *
 * @param {{ preset: string, projectName: string, definition: Record<string, any>, overrides?: Record<string, any> }} input
 */
export function buildSchema({ preset, projectName, definition, overrides = {} }) {
  const schema = {
    schema_version: SCHEMA_VERSION,
    project_name: projectName || preset,
    preset,
    created_at: new Date().toISOString(),
    eval_pipeline: { ...definition.eval_pipeline, ...(overrides.eval_pipeline ?? {}) },
    raw_metrics: { ...definition.raw_metrics, ...(overrides.raw_metrics ?? {}) },
    derived_metrics: { ...definition.derived_metrics, ...(overrides.derived_metrics ?? {}) },
    constraints: overrides.constraints ?? definition.constraints ?? [],
  };
  const categories = { ...definition.categories, ...(overrides.categories ?? {}) };
  if (Object.keys(categories).length > 0) schema.categories = categories;
  return validateSchema(schema);
}

/**
 * Validate and normalize a schema document.
 *
 * @param {unknown} input
 */
export function validateSchema(input) {
  if (!input || typeof input !== 'object') {
    throw invalid('schema must be an object');
  }
  const schema = JSON.parse(JSON.stringify(input));
  if (schema.schema_version !== SCHEMA_VERSION) {
    throw invalid(`schema_version must be ${SCHEMA_VERSION}`, { found: schema.schema_version });
  }
  if (typeof schema.preset !== 'string' || schema.preset === '') {
    throw invalid('preset is required');
  }
  if (typeof schema.project_name !== 'string' || schema.project_name === '') {
    schema.project_name = schema.preset;
  }

  const pipeline = schema.eval_pipeline;
  if (!pipeline || typeof pipeline !== 'object') throw invalid('eval_pipeline is required');
  if (typeof pipeline.executable !== 'string' || pipeline.executable.trim() === '') {
    throw invalid('eval_pipeline.executable is required');
  }
  if (pipeline.shell === true) {
    throw invalid('eval_pipeline.shell is not supported; use executable + args');
  }
  pipeline.args = asStringArray(pipeline.args ?? [], 'eval_pipeline.args');
  pipeline.cwd = typeof pipeline.cwd === 'string' && pipeline.cwd !== '' ? pipeline.cwd : '.';
  if (path.isAbsolute(pipeline.cwd)) throw invalid('eval_pipeline.cwd must be relative to the repository');
  pipeline.timeout_sec = Number(pipeline.timeout_sec ?? 300);
  if (!Number.isFinite(pipeline.timeout_sec) || pipeline.timeout_sec <= 0 || pipeline.timeout_sec > 86_400) {
    throw invalid('eval_pipeline.timeout_sec must be within (0, 86400]');
  }
  pipeline.use_worktree = pipeline.use_worktree !== false;
  pipeline.protected_files = asStringArray(pipeline.protected_files ?? [], 'eval_pipeline.protected_files');
  pipeline.clean = asStringArray(pipeline.clean ?? [], 'eval_pipeline.clean');

  // Optional OS-sandbox device passthrough and confinement escape hatch.
  // Both are normalized ONLY when their key is already present: schemaHash()
  // covers this whole object and feeds eval_env_hash, so injecting a default
  // here would invalidate every baseline created by an older plugin version.
  if (pipeline.devices !== undefined) {
    try {
      pipeline.devices = normalizeDeviceDeclarations(pipeline.devices);
    } catch (error) {
      throw invalid(`eval_pipeline.devices: ${error.message}`);
    }
  }
  if (pipeline.confine !== undefined && typeof pipeline.confine !== 'boolean') {
    throw invalid('eval_pipeline.confine must be a boolean');
  }

  // Categories are optional: an old schema without them keeps its hash, and a
  // declared or referenced category is normalized before metrics read it.
  const categories = {};
  if (schema.categories !== undefined) {
    if (!schema.categories || typeof schema.categories !== 'object' || Array.isArray(schema.categories)) {
      throw invalid('categories must be an object keyed by category id');
    }
    for (const [id, category] of Object.entries(schema.categories)) {
      if (!NAME_PATTERN.test(id)) throw invalid(`category id '${id}' must be an identifier`);
      const entry = category && typeof category === 'object' ? category : {};
      categories[id] = {
        label: String(entry.label ?? id),
        order: Number.isFinite(Number(entry.order)) ? Number(entry.order) : 999,
      };
    }
  }

  // A metric may select a declared category or create one by naming it.
  const declareCategory = (metric, name) => {
    if (metric.category === undefined || metric.category === null || metric.category === '') return;
    metric.category = String(metric.category);
    if (!NAME_PATTERN.test(metric.category)) {
      throw invalid(`metric '${name}' has an invalid category id '${metric.category}'`);
    }
    if (!categories[metric.category]) categories[metric.category] = { label: metric.category, order: 999 };
  };

  // Raw metrics
  const raw = schema.raw_metrics ?? {};
  if (typeof raw !== 'object' || Array.isArray(raw)) throw invalid('raw_metrics must be an object');
  for (const [name, metric] of Object.entries(raw)) {
    if (!NAME_PATTERN.test(name)) throw invalid(`raw metric name '${name}' must be an identifier`);
    if (!metric || typeof metric !== 'object') throw invalid(`raw metric '${name}' must be an object`);
    metric.label = String(metric.label ?? name);
    metric.unit = String(metric.unit ?? '');
    if (!GOALS.has(metric.goal ?? 'none')) {
      throw invalid(`raw metric '${name}' has an invalid goal`, { goal: metric.goal });
    }
    metric.goal = metric.goal ?? 'none';
    declareCategory(metric, name);
    const extractor = metric.extractor;
    if (!extractor || typeof extractor !== 'object') throw invalid(`raw metric '${name}' needs an extractor`);
    if (!EXTRACTOR_TYPES.has(extractor.type)) {
      throw invalid(`raw metric '${name}' has an unsupported extractor type`, { type: extractor.type });
    }
    if (typeof extractor.source_file !== 'string' || extractor.source_file === '') {
      throw invalid(`raw metric '${name}' needs extractor.source_file`);
    }
    if (path.isAbsolute(extractor.source_file)) {
      throw invalid(`raw metric '${name}' source_file must be relative to the repository`);
    }
    extractor.dtype = extractor.dtype ?? 'float';
    if (!['int', 'float'].includes(extractor.dtype)) {
      throw invalid(`raw metric '${name}' has an invalid dtype`, { dtype: extractor.dtype });
    }
    if (extractor.type === 'regex' && typeof extractor.pattern !== 'string') {
      throw invalid(`raw metric '${name}' regex extractor needs a pattern`);
    }
    if (extractor.type === 'jsonpath' && typeof extractor.path !== 'string') {
      throw invalid(`raw metric '${name}' jsonpath extractor needs a path`);
    }
    if (extractor.type === 'csv' && typeof extractor.column !== 'string') {
      throw invalid(`raw metric '${name}' csv extractor needs a column`);
    }
  }

  // Derived metrics
  const derived = schema.derived_metrics ?? {};
  if (typeof derived !== 'object' || Array.isArray(derived)) throw invalid('derived_metrics must be an object');
  for (const [name, metric] of Object.entries(derived)) {
    if (!NAME_PATTERN.test(name)) throw invalid(`derived metric name '${name}' must be an identifier`);
    if (Object.hasOwn(raw, name)) throw invalid(`derived metric '${name}' collides with a raw metric`);
    if (!metric || typeof metric !== 'object') throw invalid(`derived metric '${name}' must be an object`);
    metric.label = String(metric.label ?? name);
    metric.unit = String(metric.unit ?? '');
    if (!GOALS.has(metric.goal ?? 'none')) {
      throw invalid(`derived metric '${name}' has an invalid goal`, { goal: metric.goal });
    }
    metric.goal = metric.goal ?? 'none';
    declareCategory(metric, name);
    const compiled = compileExpression(metric.expr);
    if (compiled.isPredicate) throw invalid(`derived metric '${name}' must produce a number, not a predicate`);
    for (const dep of compiled.deps) {
      if (!Object.hasOwn(raw, dep) && !Object.hasOwn(derived, dep)) {
        throw invalid(`derived metric '${name}' references unknown metric '${dep}'`);
      }
    }
  }

  // Constraints
  const constraints = schema.constraints ?? [];
  if (!Array.isArray(constraints)) throw invalid('constraints must be an array');
  const seen = new Set();
  for (const constraint of constraints) {
    if (!constraint || typeof constraint !== 'object') throw invalid('each constraint must be an object');
    if (typeof constraint.id !== 'string' || !/^[A-Za-z0-9_.-]+$/.test(constraint.id)) {
      throw invalid('constraint id is required and must be alphanumeric');
    }
    if (seen.has(constraint.id)) throw invalid(`duplicate constraint id '${constraint.id}'`);
    seen.add(constraint.id);
    if (typeof constraint.expr !== 'string') throw invalid(`constraint '${constraint.id}' needs an expr`);
    const compiled = compileExpression(constraint.expr);
    if (!compiled.isPredicate) {
      throw invalid(`constraint '${constraint.id}' must contain a comparison`, { expr: constraint.expr });
    }
    for (const dep of compiled.deps) {
      if (!Object.hasOwn(raw, dep) && !Object.hasOwn(derived, dep)) {
        throw invalid(`constraint '${constraint.id}' references unknown metric '${dep}'`);
      }
    }
    constraint.severity = constraint.severity === 'soft' ? 'soft' : 'hard';
    constraint.description = String(constraint.description ?? '');
  }

  schema.constraints = constraints;
  if (Object.keys(categories).length > 0) schema.categories = categories;
  else delete schema.categories;

  // Compile once so dependency cycles surface at validation time, and retain the
  // topological evaluation plan without polluting JSON serialisation or hashes.
  const plan = compileAll(schema.derived_metrics, schema.constraints);
  Object.defineProperty(schema, '__plan', {
    value: plan,
    enumerable: false,
    configurable: true,
  });
  return schema;
}

/** @param {Record<string, any>} schema */
export function schemaHash(schema) {
  const { created_at: _createdAt, ...stable } = schema;
  return sha256(canonicalJson(stable));
}

/** Categories a schema may omit; the panel still groups those metrics sensibly. */
const INFERRED_CATEGORIES = [
  [/test|coverage|pass_rate/i, 'tests'],
  [/loc|file|lines|complexity/i, 'code'],
  [/lut|ff|bram|wns|tns|fmax|power|period|latency|throughput|gflops|tflops|reg|smem|dtype|error|^[mnkv]$/i, 'hardware'],
];

/** @param {string} name */
export function inferCategory(name) {
  for (const [pattern, category] of INFERRED_CATEGORIES) {
    if (pattern.test(String(name))) return category;
  }
  return 'other';
}

/**
 * @param {Record<string, any>} schema
 * @param {string} category
 */
function categoryLabel(schema, category) {
  return schema.categories?.[category]?.label ?? null;
}

/**
 * Transitive raw-metric dependencies of a derived metric, sorted stably.
 *
 * @param {Record<string, any>} schema
 * @param {string} rootName
 * @returns {string[]}
 */
export function rawDependenciesOf(schema, rootName) {
  const raw = schema?.raw_metrics ?? {};
  const derived = schema?.derived_metrics ?? {};
  const compiled = schema?.__plan?.compiled;
  const seen = new Set();
  const rawDeps = new Set();
  const walk = (name) => {
    if (seen.has(name)) return;
    seen.add(name);
    if (Object.hasOwn(raw, name)) {
      rawDeps.add(name);
      return;
    }
    const spec = derived[name];
    if (!spec) return;
    const expr = compiled?.get(name) ?? compileExpression(spec.expr);
    for (const dep of expr.deps) walk(dep);
  };
  walk(rootName);
  return [...rawDeps].sort();
}

/** @param {Record<string, any>} schema */
export function metricCatalog(schema) {
  /** @type {Record<string, { name: string, label: string, unit: string, goal: string, kind: 'raw' | 'derived', category: string, categoryLabel: string | null, raw_deps?: string[] }>} */
  const catalog = {};
  const entry = (name, metric, kind) => {
    const category = metric.category || inferCategory(name);
    catalog[name] = {
      name,
      label: metric.label,
      unit: metric.unit,
      goal: metric.goal,
      kind,
      category,
      categoryLabel: categoryLabel(schema, category),
      ...(kind === 'derived' ? { raw_deps: rawDependenciesOf(schema, name) } : {}),
    };
  };
  for (const [name, metric] of Object.entries(schema.raw_metrics ?? {})) entry(name, metric, 'raw');
  for (const [name, metric] of Object.entries(schema.derived_metrics ?? {})) entry(name, metric, 'derived');
  return catalog;
}

function asStringArray(value, field) {
  if (!Array.isArray(value)) throw invalid(`${field} must be an array`);
  return value.map((entry) => {
    if (typeof entry !== 'string' || entry === '') throw invalid(`${field} must contain non-empty strings`);
    if (path.isAbsolute(entry)) throw invalid(`${field} must contain repository-relative paths`);
    return entry;
  });
}

function invalid(message, details) {
  return new MilestoneError(ErrorCode.INVALID_SCHEMA, message, details);
}
