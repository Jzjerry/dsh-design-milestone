/**
 * Filesystem helpers shared by the store, the runner and the protection layer.
 */
import { createHash } from 'node:crypto';
import path from 'node:path';
import { ErrorCode, MilestoneError } from '../shared/errors.js';

/** @param {string} text */
export function sha256(text) {
  return `sha256:${createHash('sha256').update(text, 'utf8').digest('hex')}`;
}

/** @param {Buffer} buffer */
export function sha256Bytes(buffer) {
  return `sha256:${createHash('sha256').update(buffer).digest('hex')}`;
}

/**
 * JSON with sorted keys, so a hash of the same logical object is stable across
 * writers and platforms.
 *
 * @param {unknown} value
 */
export function canonicalJson(value) {
  return JSON.stringify(sortDeep(value));
}

/** @param {unknown} value */
function sortDeep(value) {
  if (Array.isArray(value)) return value.map(sortDeep);
  if (value && typeof value === 'object') {
    /** @type {Record<string, unknown>} */
    const out = {};
    for (const key of Object.keys(/** @type {Record<string, unknown>} */ (value)).sort()) {
      out[key] = sortDeep(/** @type {Record<string, unknown>} */ (value)[key]);
    }
    return out;
  }
  return value;
}

/**
 * Resolve `relative` inside `root` and refuse anything that escapes it, symlinks
 * included.
 *
 * @param {string} root absolute directory
 * @param {string} relative path declared by a schema or a caller
 */
export function resolveInside(root, relative) {
  if (typeof relative !== 'string' || relative === '') {
    throw new MilestoneError(ErrorCode.EVIDENCE_ESCAPE, 'A path is required');
  }
  if (path.isAbsolute(relative)) {
    const absolute = path.resolve(relative);
    const rootResolved = path.resolve(root);
    if (absolute !== rootResolved && !absolute.startsWith(`${rootResolved}${path.sep}`)) {
      throw new MilestoneError(ErrorCode.EVIDENCE_ESCAPE, `Absolute path escapes the project: ${relative}`, { relative });
    }
    return absolute;
  }
  const absolute = path.resolve(root, relative);
  const rootResolved = path.resolve(root);
  if (absolute !== rootResolved && !absolute.startsWith(`${rootResolved}${path.sep}`)) {
    throw new MilestoneError(ErrorCode.EVIDENCE_ESCAPE, `Path escapes the project: ${relative}`, { relative });
  }
  return absolute;
}

/**
 * True when `child` is `parent` or lives below it, after resolving symlinks for
 * the parts that exist.
 *
 * @param {import('node:fs/promises')} fs
 * @param {string} parent
 * @param {string} child
 */
export async function isContained(fs, parent, child) {
  const realParent = await realpathOrSelf(fs, parent);
  const realChild = await realpathOrSelf(fs, child);
  return realChild === realParent || realChild.startsWith(`${realParent}${path.sep}`);
}

async function realpathOrSelf(fs, target) {
  try {
    return await fs.realpath(target);
  } catch {
    return path.resolve(target);
  }
}

/**
 * Write a file so that readers never observe a partial document.
 *
 * @param {import('node:fs/promises')} fs
 * @param {string} file
 * @param {string} content
 */
export async function writeFileAtomic(fs, file, content) {
  const temporary = `${file}.tmp-${process.pid}-${Date.now()}`;
  await fs.writeFile(temporary, content, 'utf8');
  await fs.rename(temporary, file);
}

/** @param {string} value */
export function shortHash(value) {
  return typeof value === 'string' ? value.slice(0, 7) : String(value);
}

/** @param {unknown} value @param {number} max */
export function truncate(value, max) {
  const text = typeof value === 'string' ? value : String(value);
  return text.length <= max ? text : `${text.slice(0, max)}…`;
}
