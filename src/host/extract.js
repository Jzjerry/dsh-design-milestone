/**
 * Deterministic metric extraction from build artifacts.
 *
 * Extractors never see model input: they read a declared file produced by the
 * hosted evaluation and return a value plus the exact location it came from so
 * the panel can open the source line later.
 */
import { ErrorCode, MilestoneError } from '../shared/errors.js';

/** Upper bound for a single artifact read, in bytes. */
const DEFAULT_MAX_BYTES = 8 * 1024 * 1024;

/** Reject obviously catastrophic regex shapes before handing text to RegExp. */
const NESTED_QUANTIFIER = /\((?:[^()\\]|\\.)*[+*](?:[^()\\]|\\.)*\)\s*[+*{]/;

/**
 * @typedef {{ source_file: string, type: 'regex', pattern: string, flags?: string, group?: number }} RegexExtractor
 * @typedef {{ source_file: string, type: 'jsonpath', path: string }} JsonPathExtractor
 * @typedef {{ source_file: string, type: 'csv', column: string, delimiter?: string, where?: Record<string, string>, row?: number }} CsvExtractor
 */

/**
 * Read one artifact as UTF-8 with a hard byte ceiling.
 *
 * @param {import('node:fs/promises')} fs
 * @param {string} absolutePath
 * @param {number} [maxBytes]
 */
export async function readArtifact(fs, absolutePath, maxBytes = DEFAULT_MAX_BYTES) {
  const stat = await fs.stat(absolutePath);
  if (!stat.isFile()) {
    throw new MilestoneError(ErrorCode.EXTRACT_FAILED, 'Artifact is not a regular file', { path: absolutePath });
  }
  if (stat.size > maxBytes) {
    throw new MilestoneError(ErrorCode.EXTRACT_FAILED, `Artifact exceeds ${maxBytes} bytes`, {
      path: absolutePath,
      size: stat.size,
    });
  }
  return fs.readFile(absolutePath, 'utf8');
}

/**
 * @param {RegexExtractor} extractor
 * @param {string} text
 */
export function extractWithRegex(extractor, text) {
  if (NESTED_QUANTIFIER.test(extractor.pattern)) {
    throw new MilestoneError(ErrorCode.EXTRACT_FAILED, 'Pattern contains a nested quantifier and was rejected', {
      pattern: extractor.pattern,
    });
  }
  const flags = extractor.flags ?? '';
  if (!/^[gimsuy]*$/.test(flags)) {
    throw new MilestoneError(ErrorCode.EXTRACT_FAILED, `Unsupported regex flags '${flags}'`);
  }
  let regex;
  try {
    regex = new RegExp(extractor.pattern, flags);
  } catch (error) {
    throw new MilestoneError(ErrorCode.EXTRACT_FAILED, `Invalid regex: ${error.message}`, {
      pattern: extractor.pattern,
    });
  }
  const match = regex.exec(text);
  if (!match) {
    throw new MilestoneError(ErrorCode.EXTRACT_FAILED, 'Pattern did not match the artifact', {
      pattern: extractor.pattern,
      source: extractor.source_file,
    });
  }
  const group = extractor.group ?? 1;
  const raw = match[group];
  if (raw === undefined) {
    throw new MilestoneError(ErrorCode.EXTRACT_FAILED, `Capture group ${group} is absent`, {
      pattern: extractor.pattern,
    });
  }
  const line = 1 + countNewlines(text.slice(0, match.index));
  return { raw: raw.trim(), location: { line, match: match[0].trim().slice(0, 200) } };
}

/**
 * Minimal, read-only JSONPath subset: `$`, `.name`, `['name']`, `[index]`.
 * Wildcards and filters are refused rather than silently ignored.
 *
 * @param {string} path
 * @param {unknown} document
 */
export function queryJsonPath(path, document) {
  if (typeof path !== 'string' || !path.startsWith('$')) {
    throw new MilestoneError(ErrorCode.EXTRACTOR_UNSUPPORTED, "JSONPath must start with '$'", { path });
  }
  if (/[*?()]/.test(path)) {
    throw new MilestoneError(ErrorCode.EXTRACTOR_UNSUPPORTED, 'Wildcards and filters are not supported', { path });
  }
  const segments = [];
  const body = path.slice(1);
  const pattern = /\.([A-Za-z_$][\w$-]*)|\[(\d+)\]|\['([^']*)'\]|\["([^"]*)"\]/g;
  let consumed = 0;
  let match;
  while ((match = pattern.exec(body)) !== null) {
    if (match.index !== consumed) break;
    consumed = pattern.lastIndex;
    if (match[1] !== undefined) segments.push(match[1]);
    else if (match[2] !== undefined) segments.push(Number(match[2]));
    else segments.push(match[3] ?? match[4]);
  }
  if (consumed !== body.length) {
    throw new MilestoneError(ErrorCode.EXTRACTOR_UNSUPPORTED, `Unsupported JSONPath segment near '${body.slice(consumed)}'`, { path });
  }
  let current = document;
  for (const segment of segments) {
    if (current === null || typeof current !== 'object') return undefined;
    if (typeof segment === 'number') {
      if (!Array.isArray(current)) return undefined;
      current = current[segment];
    } else {
      if (Array.isArray(current) || !Object.hasOwn(current, segment)) return undefined;
      current = current[segment];
    }
  }
  return current;
}

/**
 * RFC 4180-ish CSV reader for reporting tables.
 *
 * @param {string} text
 * @param {string} delimiter
 */
export function parseCsv(text, delimiter = ',') {
  /** @type {string[][]} */
  const rows = [];
  /** @type {string[]} */
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
    } else if (char === delimiter) {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((entry) => entry.length > 0 && !(entry.length === 1 && entry[0] === ''));
}

/**
 * @param {CsvExtractor} extractor
 * @param {string} text
 */
export function extractWithCsv(extractor, text) {
  const rows = parseCsv(text, extractor.delimiter ?? ',');
  if (rows.length < 2) {
    throw new MilestoneError(ErrorCode.EXTRACT_FAILED, 'CSV artifact has no data rows', {
      source: extractor.source_file,
    });
  }
  const header = rows[0].map((cell) => cell.trim());
  const columnIndex = header.indexOf(extractor.column);
  if (columnIndex < 0) {
    throw new MilestoneError(ErrorCode.EXTRACT_FAILED, `CSV column '${extractor.column}' not found`, {
      columns: header,
    });
  }
  const dataRows = rows.slice(1);
  let selectedIndex = 0;
  let selected = dataRows[0];
  if (extractor.where) {
    const predicates = Object.entries(extractor.where).map(([column, expected]) => {
      const index = header.indexOf(column);
      if (index < 0) {
        throw new MilestoneError(ErrorCode.EXTRACT_FAILED, `CSV filter column '${column}' not found`, {
          columns: header,
        });
      }
      return { index, expected };
    });
    const found = dataRows.findIndex((candidate) =>
      predicates.every((predicate) => (candidate[predicate.index] ?? '').trim() === predicate.expected));
    if (found < 0) {
      throw new MilestoneError(ErrorCode.EXTRACT_FAILED, 'CSV row filter matched no row', {
        where: extractor.where,
      });
    }
    selectedIndex = found;
    selected = dataRows[found];
  } else if (typeof extractor.row === 'number') {
    if (extractor.row < 0 || extractor.row >= dataRows.length) {
      throw new MilestoneError(ErrorCode.EXTRACT_FAILED, 'CSV row index out of range', { row: extractor.row });
    }
    selectedIndex = extractor.row;
    selected = dataRows[extractor.row];
  }
  return {
    raw: (selected[columnIndex] ?? '').trim(),
    location: { line: selectedIndex + 2, column: extractor.column },
  };
}

/**
 * Dispatch one extractor against a decoded artifact text.
 *
 * @param {RegexExtractor | JsonPathExtractor | CsvExtractor} extractor
 * @param {string} text
 */
export function runExtractor(extractor, text) {
  switch (extractor.type) {
    case 'regex':
      return extractWithRegex(extractor, text);
    case 'jsonpath': {
      let document;
      try {
        document = JSON.parse(text);
      } catch (error) {
        throw new MilestoneError(ErrorCode.EXTRACT_FAILED, `Artifact is not valid JSON: ${error.message}`, {
          source: extractor.source_file,
        });
      }
      const value = queryJsonPath(extractor.path, document);
      if (value === undefined) {
        throw new MilestoneError(ErrorCode.EXTRACT_FAILED, 'JSONPath matched no value', { path: extractor.path });
      }
      return { raw: String(value), location: { jsonPath: extractor.path } };
    }
    case 'csv':
      return extractWithCsv(extractor, text);
    default:
      throw new MilestoneError(ErrorCode.EXTRACTOR_UNSUPPORTED, `Unsupported extractor type '${extractor.type}'`, {
        type: extractor.type,
      });
  }
}

/**
 * Parse a matched token into the declared dtype with strict validation.
 *
 * @param {string} raw
 * @param {'int' | 'float' | undefined} dtype
 */
export function coerceValue(raw, dtype) {
  if (dtype === 'int') {
    if (!/^[+-]?\d+$/.test(raw)) {
      throw new MilestoneError(ErrorCode.EXTRACT_FAILED, `Expected an integer, found '${raw}'`, { raw });
    }
    const value = Number(raw);
    if (!Number.isSafeInteger(value)) {
      throw new MilestoneError(ErrorCode.EXTRACT_FAILED, `Integer '${raw}' exceeds safe range`, { raw });
    }
    return value;
  }
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw)) {
    throw new MilestoneError(ErrorCode.EXTRACT_FAILED, `Expected a number, found '${raw}'`, { raw });
  }
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    throw new MilestoneError(ErrorCode.EXTRACT_FAILED, `Number '${raw}' is not finite`, { raw });
  }
  return value;
}

function countNewlines(text) {
  let count = 0;
  for (let i = 0; i < text.length; i += 1) if (text[i] === '\n') count += 1;
  return count;
}
