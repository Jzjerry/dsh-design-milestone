/**
 * Chart math shared by the panel bundle and the tests.
 *
 * Kept dependency-free and DOM-free so `node --test` can exercise it directly
 * while the Client bundle imports the very same module.
 */

/** Pseudo axis: the record's commit, drawn as a category axis of short hashes. */
export const COMMIT_KEY = '__commit__';

/** Seven characters, the same prefix the panel prints next to each record. */
export function shortCommit(record) {
  return String(record?.commit || '').slice(0, 7) || '—';
}

/**
 * Axis choices: the record order (X only) plus every configured metric.
 *
 * @param {{ metrics?: readonly { name: string, label?: string, unit?: string }[] }} data
 */
export function axisOptions(data) {
  const metrics = (data?.metrics || []).map((metric) => ({
    key: metric.name,
    label: metric.label || metric.name,
    unit: metric.unit || '',
  }));
  return { x: [{ key: COMMIT_KEY, label: '提交', unit: '' }, ...metrics], y: metrics };
}

function numeric(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * Points actually usable on the chart. A record missing either axis is skipped
 * rather than guessed, which keeps the line honest.
 *
 * @param {readonly any[]} records
 * @param {string} xKey
 * @param {string} yKey
 */
export function buildSeries(records, xKey, yKey) {
  const points = [];
  (records || []).forEach((record, index) => {
    const y = numeric(record?.values?.[yKey]);
    if (y === null) return;
    if (xKey === COMMIT_KEY) {
      points.push({ x: shortCommit(record), y, record });
      return;
    }
    const x = numeric(record?.values?.[xKey]);
    if (x === null) return;
    points.push({ x, y, record });
  });
  if (xKey !== COMMIT_KEY) {
    points.sort((a, b) => a.x - b.x || String(a.record.commit).localeCompare(String(b.record.commit)));
  }
  return points;
}

/** Round tick bounds so a line chart reads 0/20/40 rather than 3.7/18.2. */
export function niceScale(min, max, divisions = 4) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return { min: 0, max: 1, ticks: [0, 0.25, 0.5, 0.75, 1] };
  }
  let low = min;
  let high = max;
  if (low === high) {
    const pad = Math.abs(low) * 0.1 || 1;
    low -= pad;
    high += pad;
  }
  const rawStep = (high - low) / Math.max(1, divisions);
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * magnitude).find((size) => size >= rawStep) ?? rawStep;
  const start = Math.floor(low / step) * step;
  const end = Math.ceil(high / step) * step;
  const ticks = [];
  for (let value = start; value <= end + step / 2; value += step) {
    ticks.push(Number(value.toFixed(10)));
  }
  return { min: start, max: end, ticks };
}

/** Compact tick text: 3831 → 3.8k, 0.75 → 0.75. */
export function formatTick(value) {
  if (!Number.isFinite(value)) return '';
  const abs = Math.abs(value);
  if (abs >= 10000) return `${Math.round(value / 1000)}k`;
  if (abs >= 1000) return `${(value / 1000).toFixed(1)}k`;
  if (abs >= 10) return String(Math.round(value));
  if (abs >= 1) return value.toFixed(1);
  return value.toFixed(2);
}
