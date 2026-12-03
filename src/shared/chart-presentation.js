import { metricDefinitionKey } from './pareto.js';

// Identity, not first appearance, sets the colour across scopes and filters.
export function sessionColor(id) {
  if (!id) return '#888888';
  let hash = 2166136261;
  for (const c of id) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619);
  const bits = hash >>> 0;
  return `hsl(${(bits % 3600) / 10}, ${56 + ((bits >>> 16) % 23)}%, ${43 + ((bits >>> 24) % 14)}%)`;
}

// Points retain their Chart.js hit indices; their X axis need not be chronological.
export function trajectoryLinks(points) {
  const indices = points.map((_, i) => i).sort((a, b) => points[a].order - points[b].order);
  return indices.slice(1).map((to, i) => {
    const from = indices[i];
    return { from, to, fromColor: sessionColor(points[from].record.session_id), toColor: sessionColor(points[to].record.session_id) };
  });
}

// Commit-series points arrive in history order. A column is a full commit,
// not a session, measurement, or seven-character display prefix.
export function commitColumns(points) {
  const columns = new Map();
  const hashes = [];
  const positions = points.map(({record}) => {
    const hash = record.commit_id || record.commit;
    const key = hash || record;
    if (!columns.has(key)) { columns.set(key, hashes.length); hashes.push(hash || `—${hashes.length + 1}`); }
    return columns.get(key);
  });
  // Most labels stay compact. Extend only ambiguous prefixes.
  const sorted = [...new Set(hashes)].sort();
  const labels = new Map(sorted.map((hash, i) => {
    let n = 7;
    while (n < hash.length && [sorted[i - 1], sorted[i + 1]].some(neighbour => neighbour?.startsWith(hash.slice(0, n)))) n++;
    return [hash, hash.slice(0, n)];
  }));
  return { positions, labels: hashes.map(hash => labels.get(hash)) };
}

// Snapshot and plot order are not evaluation order (e.g. re-evaluating old commits).
export function comparableDelta(records, selected, key, options) {
  const eligible = r => r?.trust_level === 'VERIFIED' && r.constraints_passed === true && Number.isFinite(r.values?.[key]);
  const useEpochs = Array.isArray(options?.epochs) && options.epochs.length > 0;
  const required = useEpochs
    ? ['session_id', 'branch', 'baseline_id']
    : ['session_id', 'branch', 'baseline_id', 'schema_hash'];
  const sameContext = useEpochs ? ['session_id', 'branch'] : required;
  if (!eligible(selected) || !required.every(k => selected[k])) return null;
  const end = Date.parse(selected.evaluated_at);
  if (!Number.isFinite(end)) return null;
  const selectedDef = useEpochs
    ? metricDefinitionKey(selected.baseline_id, options.epochs, key, options)
    : null;
  let prior = null, latest = -Infinity, ambiguous = false;
  for (const r of records) {
    const at = Date.parse(r.evaluated_at);
    if (!eligible(r) || !required.every(k => r[k]) || !sameContext.every(k => r[k] === selected[k]) || r.record_id === selected.record_id || !(at < end && at >= latest)) continue;
    if (selectedDef !== null && metricDefinitionKey(r.baseline_id, options.epochs, key, options) !== selectedDef) continue;
    ambiguous = at === latest; latest = at; prior = r;
  }
  if (!prior || ambiguous) return null;
  const delta = selected.values[key] - prior.values[key];
  return Number.isFinite(delta) ? {delta, record:prior} : null;
}

// A metric is only comparable within one definition. Each locked baseline
// carries per-metric signatures, so a changed extractor starts a new segment
// instead of joining two different measurements into one trend.
export function metricEpochs(points, epochs, metric, options = {}) {
  const keys = points.map(({ record }) => metricDefinitionKey(record?.baseline_id, epochs, metric, options));
  const boundaries = [];
  for (let i = 1; i < keys.length; i++) if (keys[i] !== keys[i - 1]) boundaries.push(i);
  // Anchor the current definition to the active baseline (last epoch) when
  // available, falling back to the last plotted point.
  const activeId = epochs?.length ? epochs[epochs.length - 1]?.baseline_id : null;
  const current = activeId
    ? metricDefinitionKey(activeId, epochs, metric, options)
    : (keys.length ? keys[keys.length - 1] : null);
  return { keys, boundaries, current, stale: keys.map((key) => key !== current) };
}

// Branch identity is a colour, not a sort key: the same branch keeps one hue.
export function branchColor(name) {
  return sessionColor(`branch:${name || '—'}`);
}

// History is a DAG, not a clock. Points are ordered so a plotted parent always
// precedes its children; repeated evaluations of the same commit stay in their
// incoming order and complete before children of that commit are emitted.
export function topoOrder(points) {
  /** @type {Map<string, number[]>} */
  const byCommit = new Map();
  points.forEach((point, index) => {
    const id = point.record?.commit_id;
    if (!id) return;
    if (!byCommit.has(id)) byCommit.set(id, []);
    byCommit.get(id).push(index);
  });
  for (const list of byCommit.values()) {
    if (list.length > 1) {
      list.sort((a, b) => {
        const ta = Date.parse(points[a].record?.evaluated_at ?? '');
        const tb = Date.parse(points[b].record?.evaluated_at ?? '');
        if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return ta - tb;
        return a - b;
      });
    }
  }
  const parents = points.map((point, index) => {
    const id = point.record?.commit_id;
    const sameCommit = id ? byCommit.get(id) ?? [] : [];
    const pos = sameCommit.indexOf(index);
    if (pos > 0) return [sameCommit[pos - 1]];
    return (point.record?.parents ?? [])
      .flatMap((parentId) => byCommit.get(parentId) ?? []);
  });
  const emitted = new Set();
  const order = [];
  while (order.length < points.length) {
    let next = points.findIndex((_, index) => !emitted.has(index) && parents[index].every((parent) => emitted.has(parent)));
    // A shallow clone can start mid-history; fall back to the oldest remaining
    // point instead of dropping the whole series.
    if (next < 0) next = points.findIndex((_, index) => !emitted.has(index));
    emitted.add(next);
    order.push(next);
  }
  return order.map((index) => points[index]);
}

// Parent edges, linking repeated evaluations of one commit sequentially and
// connecting child commits from the most recent evaluation of their parent.
export function branchEdges(points) {
  const latestByCommit = new Map();
  const lastOnBranch = new Map();
  const edges = [];
  points.forEach((point, index) => {
    const record = point.record ?? {};
    const id = record.commit_id;
    const branch = record.branch || '';
    if (id && latestByCommit.has(id)) {
      edges.push({ from: latestByCommit.get(id), to: index, branch });
      latestByCommit.set(id, index);
      lastOnBranch.set(branch, index);
      return;
    }
    const plottedParents = (record.parents ?? []).map((parentId) => latestByCommit.get(parentId))
      .filter((parent) => parent !== undefined && parent < index);
    const source = plottedParents.length > 0
      ? plottedParents[0]
      : lastOnBranch.has(branch) ? lastOnBranch.get(branch) : index > 0 ? index - 1 : -1;
    for (const parent of plottedParents) edges.push({ from: parent, to: index, branch });
    if (plottedParents.length === 0 && source >= 0) edges.push({ from: source, to: index, branch });
    if (id) latestByCommit.set(id, index);
    lastOnBranch.set(branch, index);
  });
  return edges;
}

export function cueDuration(previous, cue, motion, reduced) {
  return Number.isFinite(cue) && cue > previous && !reduced ? ({ light: 240, vivid: 420 }[motion] || 0) : 0;
}

// The host's ThemePresenter writes the resolved scheme and token overrides to body.
export function observeChartTheme(doc, onChange) {
  const observer = new doc.defaultView.MutationObserver(onChange);
  observer.observe(doc.body, { attributes: true, attributeFilter: ['data-ds-dark-theme', 'style'] });
  return () => observer.disconnect();
}

// Fixed, theme-independent swatches for the opt-in "Color by Session" view.
// The identity hash still decides the swatch, so a Session keeps its colour.
export const SESSION_SWATCHES = ['#4e79a7', '#f28e2b', '#59a14f', '#b07aa1', '#e15759', '#76b7b2'];
export function sessionSwatch(id) {
  if (!id) return '#8a8f98';
  let hash = 2166136261;
  for (const c of id) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619);
  return SESSION_SWATCHES[(hash >>> 0) % SESSION_SWATCHES.length];
}

/** Records that may define progress: trusted and passing every hard constraint. */
export function eligibleRecord(record) {
  return (record?.trust_level === 'VERIFIED' || record?.trust_level === 'ARTIFACT') && record?.constraints_passed === true;
}

const better = (goal, a, b) => (goal === 'maximize' ? a > b : a < b);

/**
 * Running best of Y in history order, aligned with `points`. Ineligible or
 * outdated-epoch points neither set nor reset the best; `best` is the index of
 * the overall winner in the active metric epoch.
 */
export function bestSoFar(points, goal, stale) {
  const series = new Array(points.length).fill(null);
  if (goal !== 'minimize' && goal !== 'maximize') return { series, best: -1 };
  const order = points.map((_, i) => i).sort((a, b) => points[a].order - points[b].order);
  let best = -1;
  for (const i of order) {
    const { y, record } = points[i];
    if (!stale?.[i] && eligibleRecord(record) && typeof y === 'number' && Number.isFinite(y) && (best < 0 || better(goal, y, points[best].y))) best = i;
    series[i] = best < 0 || stale?.[i] ? null : points[best].y;
  }
  return { series, best };
}

/**
 * Two-dimensional Pareto frontier of the plotted points, returned as point
 * indices sorted by X. The snapshot frontier spans every objective and is not
 * the frontier of the two axes on screen. Outdated metric definitions are excluded.
 */
export function frontier2d(points, goalX, goalY, stale) {
  const goals = [goalX, goalY];
  if (!goals.every((goal) => goal === 'minimize' || goal === 'maximize')) return [];
  const sign = goals.map((goal) => (goal === 'maximize' ? -1 : 1));
  const candidates = [];
  points.forEach((point, i) => {
    if (!stale?.[i] && eligibleRecord(point.record) && Number.isFinite(point.x) && Number.isFinite(point.y)) candidates.push({ i, v: [point.x * sign[0], point.y * sign[1]] });
  });
  const dominated = (a, b) => b.v[0] <= a.v[0] && b.v[1] <= a.v[1] && (b.v[0] < a.v[0] || b.v[1] < a.v[1]);
  const seen = new Set();
  return candidates
    .filter((a) => !candidates.some((b) => b !== a && dominated(a, b)))
    // Identical measurements share one step on the staircase.
    .filter(({ v }) => { const key = v.join(); if (seen.has(key)) return false; seen.add(key); return true; })
    .map(({ i }) => i)
    .sort((a, b) => points[a].x - points[b].x);
}

/** Whether a change is an improvement, a regression or neither, for this goal. */
export function deltaTone(delta, goal) {
  if (typeof delta !== 'number' || !Number.isFinite(delta)) return 'none';
  if (delta === 0) return 'flat';
  if (goal !== 'minimize' && goal !== 'maximize') return 'neutral';
  return better(goal, delta, 0) ? 'good' : 'bad';
}

/** Plot corner where the ideal record would sit (Y grows upwards). */
export function idealCorner(goalX, goalY) {
  const known = (goal) => goal === 'minimize' || goal === 'maximize';
  if (!known(goalX) || !known(goalY)) return null;
  return { x: goalX === 'maximize' ? 'right' : 'left', y: goalY === 'maximize' ? 'top' : 'bottom' };
}

/**
 * Derive honest OHLC candles from plotted commit history.
 *
 * Open comes from the DAG parent (or previous point) within the same metric
 * epoch; High/Low span Open, Close, and any sibling evaluations on the same
 * commit so repeated runs naturally form wicks without fabricating noise.
 */
export function buildCandles(points, { edges = [], byCommit = false, goal = 'none', epochBreaks = [], staleMask = [] } = {}) {
  if (!points?.length) return [];
  const cuts = new Set(epochBreaks || []);
  const parentOf = new Map();
  if (byCommit && edges?.length) {
    for (const edge of edges) {
      if (!parentOf.has(edge.to) && edge.from < edge.to) parentOf.set(edge.to, edge.from);
    }
  }
  // Collect intra-commit range within the same non-cut segment so repeated
  // evaluations of one commit produce authentic wicks.
  const commitRange = new Map();
  let epochId = 0;
  points.forEach((pt, i) => {
    if (cuts.has(i)) epochId++;
    const cid = pt.record?.commit_id || pt.record?.commit;
    if (!cid || typeof pt.y !== 'number' || !Number.isFinite(pt.y)) return;
    const key = `${epochId}:${cid}`;
    const entry = commitRange.get(key) ?? { min: pt.y, max: pt.y };
    if (pt.y < entry.min) entry.min = pt.y;
    if (pt.y > entry.max) entry.max = pt.y;
    commitRange.set(key, entry);
  });

  epochId = 0;
  return points.map((pt, i) => {
    if (cuts.has(i)) epochId++;
    const close = typeof pt.y === 'number' && Number.isFinite(pt.y) ? pt.y : 0;
    const prevIdx = cuts.has(i) ? -1 : (parentOf.has(i) ? parentOf.get(i) : i - 1);
    const sameEpoch = prevIdx >= 0 && Boolean(staleMask?.[prevIdx]) === Boolean(staleMask?.[i]);
    const open = sameEpoch && typeof points[prevIdx]?.y === 'number' && Number.isFinite(points[prevIdx].y)
      ? points[prevIdx].y
      : close;
    const cid = pt.record?.commit_id || pt.record?.commit;
    const range = cid ? commitRange.get(`${epochId}:${cid}`) : null;
    const high = Math.max(open, close, range ? range.max : close);
    const low = Math.min(open, close, range ? range.min : close);
    const delta = close - open;
    const tone = deltaTone(delta, goal);
    const pct = open !== 0 && Number.isFinite(open) ? (delta / Math.abs(open)) * 100 : null;
    return { open, close, high, low, delta, tone, pct };
  });
}

/**
 * Normalized [0..1] activity volume per point for the optional candlestick
 * volume histogram. Uses per-step telemetry tokens/turns delta when available,
 * falling back to |close - open| movement magnitude.
 */
export function buildVolumes(points, candles = []) {
  if (!points?.length) return [];
  const readCost = (rec) => {
    const t = rec?.cumulative_telemetry ?? rec?.telemetry;
    if (Number.isFinite(t?.tokens)) return t.tokens;
    if (Number.isFinite(t?.turns)) return t.turns;
    return null;
  };
  const costs = points.map((p) => readCost(p.record));
  const hasTelemetry = costs.some((c) => c !== null);
  const raw = points.map((_, i) => {
    if (hasTelemetry && costs[i] !== null) {
      let prev = null;
      for (let j = i - 1; j >= 0; j--) {
        if (costs[j] !== null) { prev = costs[j]; break; }
      }
      return prev !== null ? Math.max(0, costs[i] - prev) : Math.max(0, costs[i]);
    }
    const c = candles[i];
    return c ? Math.abs(c.close - c.open) : 0;
  });
  const max = Math.max(...raw, 0);
  if (max <= 0) return raw.map(() => 0.12);
  return raw.map((v) => (v <= 0 ? 0.08 : 0.1 + 0.9 * (v / max)));
}

/** Rolling arithmetic moving average within each non-stale epoch segment. */
export function movingAverage(points, period = 5, staleMask = []) {
  const out = new Array(points?.length || 0).fill(null);
  if (!points?.length || period < 2) return out;
  const win = [];
  for (let i = 0; i < points.length; i++) {
    const y = points[i]?.y;
    if (staleMask?.[i] || typeof y !== 'number' || !Number.isFinite(y)) {
      win.length = 0;
      continue;
    }
    win.push(y);
    if (win.length > period) win.shift();
    if (win.length >= 2) {
      let sum = 0;
      for (let k = 0; k < win.length; k++) sum += win[k];
      out[i] = sum / win.length;
    }
  }
  return out;
}

export function formatPercent(pct) {
  if (typeof pct !== 'number' || !Number.isFinite(pct)) return '';
  const abs = Math.abs(pct);
  const num = abs >= 100 ? abs.toFixed(0) : abs >= 10 ? abs.toFixed(1) : abs.toFixed(2);
  return `${pct > 0 ? '+' : pct < 0 ? '−' : ''}${num}%`;
}

/**
 * Relative size of a measured change: the percentage of the reference value and,
 * when the reference is positive, the new/old multiple.
 *
 * The percentage divides by `|base|` so its sign always follows the movement
 * (a metric improving from −10 to −4 reads +60%, not −60%). A zero or unknown
 * reference has no meaningful relative size, and a multiple is only reported
 * against a positive reference because "×0.5" on a negative base would describe
 * a halved magnitude while the arrow says the value grew.
 *
 * @param {number} delta absolute change (new − old)
 * @param {number | null | undefined} base the reference value
 * @returns {{ delta: number, percent: number | null, factor: number | null } | null}
 */
export function changeOf(delta, base) {
  if (typeof delta !== 'number' || !Number.isFinite(delta)) return null;
  if (typeof base !== 'number' || !Number.isFinite(base) || base === 0) {
    return { delta, percent: null, factor: null };
  }
  return {
    delta,
    percent: (delta / Math.abs(base)) * 100,
    factor: base > 0 ? (base + delta) / base : null,
  };
}

/** Render a new/old multiple as `×1.12`; unusable ratios render as ''. */
export function formatFactor(factor) {
  if (typeof factor !== 'number' || !Number.isFinite(factor) || factor <= 0) return '';
  const digits = factor >= 100 ? 0 : factor >= 10 ? 1 : 2;
  const text = factor.toFixed(digits).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
  return `×${text}`;
}

/** One compact phrase for a change: `+11.1% · ×1.11`, or '' when it has no relative size. */
export function relativeText(change) {
  if (!change) return '';
  return [formatPercent(change.percent), formatFactor(change.factor)].filter(Boolean).join(' · ');
}

/** The delta and its relative size, for places that show both. */
export function changeText(delta, base) {
  const change = changeOf(delta, base);
  const relative = relativeText(change);
  return relative ? `${delta > 0 ? '+' : delta < 0 ? '−' : '±'}${Math.abs(delta)} · ${relative}` : '';
}
