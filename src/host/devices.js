/**
 * Device passthrough for confined accelerator evaluations.
 *
 * DSH's `sandbox.confine()` builds a bwrap profile whose `--dev /dev` mounts a
 * fresh devtmpfs, so a CUDA/ROCm kernel cannot see any host device node even
 * though file isolation is otherwise intact. We keep the official confinement
 * and add `--dev-bind <node> <node>` for an explicit allowlist of accelerator
 * nodes to the argv the sandbox provider returns.
 *
 * `schema.json` declares *what* is needed (a capability token or an absolute
 * /dev path); the concrete nodes are resolved here at run time so one schema
 * works on hosts with different GPU counts. The resolved list is stored on the
 * run record so a VERIFIED result can answer "which devices were granted?".
 */
import path from 'node:path';

/** Builtin capability tokens and the /dev patterns they expand to. */
export const DEVICE_PROFILES = {
  nvidia: [
    '/dev/nvidia[0-9]*',
    '/dev/nvidiactl',
    '/dev/nvidia-uvm',
    '/dev/nvidia-uvm-tools',
    '/dev/nvidia-modeset',
    '/dev/nvidia-caps/*',
  ],
  rocm: ['/dev/kfd', '/dev/dri/renderD*', '/dev/dri/card*'],
};

export const DEVICE_TOKENS = Object.keys(DEVICE_PROFILES);

/**
 * Validate and normalize `eval_pipeline.devices`.
 *
 * Deliberately throws a plain Error: the schema layer wraps it in its own
 * INVALID_SCHEMA error. Callers must NOT write a default value into the schema
 * (`schemaHash()` covers the whole object), so this runs only when the key is
 * already present.
 *
 * @param {unknown} input
 * @returns {string[]}
 */
export function normalizeDeviceDeclarations(input) {
  const entries = typeof input === 'string' ? [input] : input;
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error('must be a non-empty string or array of strings');
  }
  const result = [];
  for (const entry of entries) {
    if (typeof entry !== 'string' || entry.length === 0 || entry.trim() !== entry || /\s/.test(entry)) {
      throw new Error(`'${String(entry)}' is not a valid device token or /dev path`);
    }
    const isToken = DEVICE_TOKENS.includes(entry);
    const isPath = entry.startsWith('/dev/')
      && entry.length > '/dev/'.length
      && !entry.includes('..')
      && !entry.includes('\\')
      && !/[^\x20-\x7e]/.test(entry);
    if (!isToken && !isPath) {
      throw new Error(`'${entry}' must be one of ${DEVICE_TOKENS.join(', ')} or an absolute /dev path`);
    }
    if (!result.includes(entry)) result.push(entry);
  }
  return result;
}

/**
 * Resolve declared tokens/patterns into concrete device nodes present on this
 * host. Only real character/block devices under /dev are returned; symlinks
 * and directories are skipped so a bind cannot escape the device namespace.
 *
 * @param {Pick<import('node:fs/promises'), 'readdir'>} fs
 * @param {readonly string[]} declarations
 * @returns {Promise<string[]>} sorted, deduplicated absolute paths
 */
export async function resolveDevices(fs, declarations) {
  const patterns = [];
  for (const entry of declarations ?? []) {
    if (Object.hasOwn(DEVICE_PROFILES, entry)) patterns.push(...DEVICE_PROFILES[entry]);
    else patterns.push(entry);
  }
  const found = new Set();
  for (const pattern of patterns) {
    const dir = path.dirname(pattern);
    const matcher = globToRegExp(path.basename(pattern));
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      continue; // this device family is absent on the host
    }
    for (const entry of entries) {
      if (!matcher.test(entry.name)) continue;
      if (entry.isSymbolicLink()) continue;
      if (!entry.isCharacterDevice() && !entry.isBlockDevice()) continue;
      found.add(path.join(dir, entry.name));
    }
  }
  return [...found].sort();
}

/**
 * Insert `--dev-bind <node> <node>` for each granted node into a confined
 * bwrap argv. Pure and fail-loud: a non-bwrap backend or a missing command
 * separator must never degrade into a silent "CUDA is not available".
 *
 * @param {readonly string[]} argv  the wrapped argv from `sandbox.confine()`
 * @param {readonly string[]} devices  concrete device nodes to grant
 * @returns {string[]} a new argv
 */
export function injectDeviceBinds(argv, devices) {
  const runner = path.basename(String(argv[0] ?? ''));
  if (runner !== 'bwrap') {
    throw new Error(`Device passthrough requires the bwrap sandbox backend (got '${runner}')`);
  }
  const separator = argv.indexOf('--');
  if (separator < 0) {
    throw new Error('Sandbox returned no command separator; cannot inject device binds');
  }
  // The profile's `--dev /dev` comes before this point; binding individual
  // nodes afterwards keeps the rest of the device namespace closed.
  const injected = [...argv];
  injected.splice(separator, 0, ...devices.flatMap((node) => ['--dev-bind', node, node]));
  return injected;
}

/** Tiny glob matcher for a single path segment: `*`, `?` and `[...]` only. */
export function globToRegExp(glob) {
  let source = '';
  for (let i = 0; i < glob.length; i += 1) {
    const ch = glob[i];
    if (ch === '*') source += '[^/]*';
    else if (ch === '?') source += '[^/]';
    else if (ch === '[') {
      const close = glob.indexOf(']', i + 1);
      if (close === -1) source += '\\[';
      else {
        source += `[${glob.slice(i + 1, close).replaceAll('\\', '\\\\')}]`;
        i = close;
      }
    } else source += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${source}$`);
}
