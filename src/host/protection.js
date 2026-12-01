/**
 * Write protection for declared baseline files.
 *
 * DSH tool guards are synchronous, so the matcher is precomputed whenever the
 * schema is loaded and cached per Session. This layer complements, but does not
 * replace, an OS sandbox: a shell command is not inspected here.
 */
import path from 'node:path';

const DETAIL_TOOLS = new Set([
  'write',
  'edit',
  'apply_patch',
  'str_replace_editor',
  'create_file',
  'delete_file',
  'move_file',
]);

/**
 * @typedef {{ exact: Set<string>, prefixes: string[] }} ProtectedMatcher
 */

/**
 * @param {readonly string[]} patterns
 * @returns {ProtectedMatcher}
 */
export function buildMatcher(patterns) {
  const exact = new Set();
  /** @type {string[]} */
  const prefixes = [];
  for (const raw of patterns) {
    const pattern = raw.replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, '');
    if (pattern === '') continue;
    if (pattern.endsWith('/**')) {
      prefixes.push(`${pattern.slice(0, -3)}/`);
    } else if (pattern.endsWith('/*')) {
      prefixes.push(`${pattern.slice(0, -2)}/`);
    } else if (pattern.endsWith('/')) {
      prefixes.push(pattern);
    } else if (/[*?[\]]/.test(pattern)) {
      // Unsupported glob: keep the literal prefix up to the first wildcard so a
      // mistake narrows protection instead of silently disabling it.
      const cut = pattern.search(/[*?[\]]/);
      const base = pattern.slice(0, cut);
      prefixes.push(base.endsWith('/') ? base : path.posix.dirname(base) + '/');
    } else {
      exact.add(pattern);
    }
  }
  return { exact, prefixes };
}

/**
 * @param {ProtectedMatcher} matcher
 * @param {string} repoRoot
 * @param {string} target absolute path
 */
export function isProtected(matcher, repoRoot, target) {
  const absolute = path.isAbsolute(target) ? path.resolve(target) : path.resolve(repoRoot, target);
  const relative = path.relative(repoRoot, absolute).replaceAll('\\', '/');
  if (relative.startsWith('../') || relative === '..') return false;
  if (relative === '.dsh/milestone' || relative.startsWith('.dsh/milestone/')) return true;
  if (matcher.exact.has(relative)) return true;
  return matcher.prefixes.some((prefix) => relative === prefix.slice(0, -1) || relative.startsWith(prefix));
}

/**
 * Paths a tool call would modify, best effort by argument shape.
 *
 * @param {unknown} args
 */
export function targetsOf(args) {
  /** @type {string[]} */
  const targets = [];
  if (!args || typeof args !== 'object') return targets;
  const record = /** @type {Record<string, unknown>} */ (args);
  for (const key of ['path', 'file_path', 'filePath', 'target', 'filename', 'new_path', 'destination', 'source']) {
    const value = record[key];
    if (typeof value === 'string' && value.trim() !== '') targets.push(value.trim());
  }
  for (const patchKey of ['input', 'patch', 'diff']) {
    const patchText = record[patchKey];
    if (typeof patchText === 'string' && patchText !== '') {
      targets.push(...patchTargets(patchText));
    }
  }
  return targets;
}

/**
 * Extract target paths from Codex-style (`*** Update File: ...`) and unified
 * diff (`--- a/...`, `+++ b/...`) patch payloads so `apply_patch` cannot bypass
 * baseline file protection.
 *
 * @param {string} patch
 * @returns {string[]}
 */
export function patchTargets(patch) {
  /** @type {Set<string>} */
  const paths = new Set();
  const codexPrefixes = ['*** Add File: ', '*** Update File: ', '*** Delete File: ', '*** Move to: '];
  for (const rawLine of patch.split(/\r?\n/)) {
    const line = rawLine.trim();
    for (const prefix of codexPrefixes) {
      if (line.startsWith(prefix)) {
        const candidate = line.slice(prefix.length).trim();
        if (candidate) paths.add(candidate);
      }
    }
    if (line.startsWith('--- ') || line.startsWith('+++ ')) {
      const token = line.slice(4).split('\t')[0].trim();
      if (token && token !== '/dev/null') {
        paths.add(token.replace(/^[ab]\//, ''));
      }
    }
  }
  return [...paths];
}

/** @param {string} name */
export function isDetailTool(name) {
  return DETAIL_TOOLS.has(name);
}
