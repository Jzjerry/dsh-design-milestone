/**
 * Chart math shared by the panel bundle and the tests.
 *
 * Kept dependency-free and DOM-free so `node --test` can exercise it directly
 * while the Client bundle imports the very same module.
 */

import { withTelemetryTotals } from './telemetry-totals.js';

/** Pseudo axis: the record's commit, drawn as evenly spaced categories. */
export const COMMIT_KEY = '__commit__';

/**
 * Session telemetry axes. These read the record's `telemetry` snapshot (or the
 * panel's session-log backfill) instead of a measured metric, and they are
 * offered on X only: they answer "how much work did each record cost".
 */
/** Pseudo axis: the record's commit timestamp, for cross-session comparison. */
export const TIME_KEY = '__time__';

export const TELEMETRY_AXES = [
  { key: '__turns__', labelKey: 'axis.turns', source: 'telemetry', field: 'turns', unit: '', category: 'dsh' },
  { key: '__tokens__', labelKey: 'axis.tokens', source: 'telemetry', field: 'tokens', unit: '', category: 'dsh' },
  {
    key: '__duration__',
    labelKey: 'axis.duration',
    source: 'telemetry',
    field: 'elapsed_ms',
    divisor: 60000,
    unit: 'min',
    category: 'dsh',
  },
];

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
    goal: metric.goal || 'none',
    source: 'value',
    category: metric.category || 'other',
    categoryLabel: metric.categoryLabel ?? null,
  }));
  return {
    x: [
      { key: COMMIT_KEY, labelKey: 'chart.axis.commit', unit: '', category: 'git' },
      { key: TIME_KEY, labelKey: 'axis.time', source: 'time', unit: '', category: 'git' },
      ...TELEMETRY_AXES,
      ...metrics,
    ],
    y: metrics,
  };
}

/**
 * Log axes require strictly positive values; a single zero or negative sample
 * makes the axis unusable instead of silently dropping points.
 *
 * @param {readonly unknown[]} values
 */
export function logApplicable(values) {
  return values.length > 0 && values.every((value) => typeof value === 'number' && Number.isFinite(value) && value > 0);
}

/**
 * Delta against the immediately preceding point in commit order, keyed by
 * record id, so a tooltip can compare a point with the run before it.
 *
 * @param {readonly { x: unknown, y: unknown, order: number, record: { record_id: string } }[]} points
 */
export function previousPoints(points) {
  const ranked = [...(points || [])].sort((a, b) => a.order - b.order);
  const previous = new Map();
  let last = null;
  for (const point of ranked) {
    if (last) {
      previous.set(point.record?.record_id, {
        point: last,
        dx: typeof point.x === 'number' && typeof last.x === 'number' ? point.x - last.x : null,
        dy: typeof point.y === 'number' && typeof last.y === 'number' ? point.y - last.y : null,
      });
    }
    last = point;
  }
  return previous;
}

function numeric(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * Read one axis value from a record. Telemetry axes fall back to the record's
 * snapshot; a record captured before telemetry existed has no value there and
 * the point is skipped rather than plotted at zero.
 *
 * @param {any} record
 * @param {{ key?: string, source?: string, field?: string, divisor?: number } | undefined} axis
 */
export function axisValue(record, axis) {
  if (!axis) return null;
  if (axis.source === 'time') {
    const at = Date.parse(record?.committed_at ?? '');
    return Number.isFinite(at) ? at : null;
  }
  if (axis.source === 'telemetry') {
    const raw = numeric((record?.cumulative_telemetry ?? record?.telemetry)?.[axis.field]);
    if (raw === null) return null;
    return axis.divisor ? raw / axis.divisor : raw;
  }
  return numeric(record?.values?.[axis.key]);
}

/**
 * Points actually usable on the chart. A record missing either axis is skipped
 * rather than guessed, which keeps the line honest.
 *
 * @param {readonly any[]} records
 * @param {string} xKey
 * @param {string} yKey
 */
function orderedPoints(records = [], xAxis, yAxis) {
  // New Hosts include totals from before the visible window. On older Hosts,
  // fold the available window before dropping records missing a plotted metric.
  const samples = [xAxis, yAxis].some(axis => axis?.source === 'telemetry') &&
    records.some(record => !record.cumulative_telemetry) ? withTelemetryTotals(records) : records;
  const points = [];
  records.forEach((record, order) => {
    const y = axisValue(samples[order], yAxis);
    const x = xAxis?.key === COMMIT_KEY ? shortCommit(record) : axisValue(samples[order], xAxis);
    if (x !== null && y !== null) points.push({ x, y, record, order });
  });
  return points;
}

export function buildSeries(records, xAxis, yAxis) {
  const points = orderedPoints(records || [], xAxis, yAxis);
  if (xAxis?.key !== COMMIT_KEY) points.sort((a, b) => a.x - b.x || a.order - b.order);
  return points;
}

/**
 * Scatter points: only records that carry both metrics, kept in commit order
 * so the arrows can follow the history.
 *
 * @param {readonly any[]} records
 * @param {string} xKey
 * @param {string} yKey
 */
/**
 * Split points by originating Session so a repository with several Sessions
 * draws one line per Session instead of one tangled polyline.
 *
 * @param {readonly any[]} points
 */
export function groupBySession(points) {
  const groups = new Map();
  for (const point of points) {
    const id = point.record?.session_id || '';
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(point);
  }
  return [...groups.entries()].map(([sessionId, groupPoints]) => ({ sessionId, points: groupPoints }));
}

export function buildScatter(records, xAxis, yAxis) {
  return orderedPoints(records || [], xAxis, yAxis).map(point => ({ ...point, branch: point.record?.branch || '' }));
}

function distinctCount(records, key) {
  const seen = new Set();
  for (const record of records || []) {
    const value = numeric(record?.values?.[key]);
    if (value !== null) seen.add(value);
  }
  return seen.size;
}

/**
 * Pick the two scatter axes. The schema objectives win while both of them
 * actually vary across the loaded records; a degenerate pair (every record
 * identical, as happens when the suite is always green) would draw a single
 * dot, so the first varying metric pair takes over.
 *
 * @param {readonly any[]} records
 * @param {readonly { metric: string }[]} objectives
 * @param {readonly { key: string }[]} metrics
 */
export function pickScatterAxes(records, objectives, metrics) {
  const varying = (keys) => keys.every((key) => distinctCount(records, key) >= 2);
  const objectiveKeys = (objectives || []).map((objective) => objective.metric).filter(Boolean);
  if (objectiveKeys.length >= 2 && varying(objectiveKeys.slice(0, 2))) {
    return { x: objectiveKeys[0], y: objectiveKeys[1] };
  }
  const metricKeys = (metrics || []).map((metric) => metric.key);
  for (let i = 0; i < metricKeys.length; i += 1) {
    for (let j = i + 1; j < metricKeys.length; j += 1) {
      if (varying([metricKeys[i], metricKeys[j]])) return { x: metricKeys[i], y: metricKeys[j] };
    }
  }
  return { x: objectiveKeys[0] ?? metricKeys[0] ?? '', y: objectiveKeys[1] ?? metricKeys[1] ?? '' };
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
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1)}M`;
  if (abs >= 1000) return `${(value / 1000).toFixed(abs >= 10_000 ? 0 : 1)}k`;
  if (abs >= 10) return String(Math.round(value));
  if (abs >= 1) return value.toFixed(1);
  return value.toFixed(2);
}

/**
 * Zoom one axis around a pointer anchor.
 *
 * `factor` > 1 widens the range (wheel down), < 1 narrows it. Logarithmic axes
 * zoom in log space so equal wheel steps feel equal on either scale. `domain`
 * is the plotted data extent and bounds how far the view may travel.
 *
 * @param {number} min current scale minimum
 * @param {number} max current scale maximum
 * @param {number} anchor value under the pointer
 * @param {number} factor multiplicative range change
 * @param {boolean} [log] zoom in log10 space
 * @param {{ min: number, max: number } | null} [domain]
 * @returns {{ min: number, max: number } | null}
 */
export function zoomRange(min, max, anchor, factor, log = false, domain = null) {
  if (![min, max, anchor, factor].every((v) => Number.isFinite(v)) || factor <= 0) return null;
  if (!(max > min)) return null;
  if (log && (min <= 0 || anchor <= 0)) return null;
  const t = (v) => (log ? Math.log(v) : v);
  const unt = (v) => (log ? Math.exp(v) : v);
  const clampedAnchor = Math.min(Math.max(anchor, min), max);
  const tmin = t(min);
  const tmax = t(max);
  const ta = t(clampedAnchor);
  const span = tmax - tmin;
  const domainSpan = domain && Number.isFinite(domain.min) && Number.isFinite(domain.max) && domain.max > domain.min
    && (!log || domain.min > 0) ? t(domain.max) - t(domain.min) : null;
  const minSpan = (domainSpan ?? span) * 0.002;
  const maxSpan = (domainSpan ?? span) * 15;
  const nextSpan = Math.min(Math.max(span * factor, minSpan), maxSpan);
  const ratio = nextSpan / span;
  return { min: unt(ta - (ta - tmin) * ratio), max: unt(ta + (tmax - ta) * ratio) };
}
