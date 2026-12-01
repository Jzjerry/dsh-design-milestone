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
export function comparableDelta(records, selected, key) {
  const eligible = r => r?.trust_level === 'VERIFIED' && r.constraints_passed === true && Number.isFinite(r.values?.[key]);
  const identity = ['session_id', 'branch', 'baseline_id', 'schema_hash'];
  if (!eligible(selected) || !identity.every(k => selected[k])) return null;
  const end = Date.parse(selected.evaluated_at);
  if (!Number.isFinite(end)) return null;
  let prior = null, latest = -Infinity, ambiguous = false;
  for (const r of records) {
    const at = Date.parse(r.evaluated_at);
    if (!eligible(r) || !identity.every(k => r[k] === selected[k]) || r.record_id === selected.record_id || !(at < end && at >= latest)) continue;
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
  // A derived metric is recomputed from stored raw values under the current
  // formula, so its whole series is one comparable definition by construction.
  if (options.derived) {
    const keys = points.map(() => 'derived');
    return { keys, boundaries: [], current: 'derived', stale: keys.map(() => false) };
  }
  const keyOf = (baselineId) => {
    const epoch = (epochs ?? []).find((entry) => entry.baseline_id === baselineId);
    const signature = epoch?.metric_hashes?.[metric];
    // The signature alone identifies the definition: a baseline that left this
    // metric untouched must not split its series. Missing definitions fall back
    // to the baseline id so they are never merged silently.
    return signature ? `s:${signature}` : `b:${baselineId ?? 'none'}`;
  };
  const keys = points.map(({ record }) => keyOf(record.baseline_id));
  const boundaries = [];
  for (let i = 1; i < keys.length; i++) if (keys[i] !== keys[i - 1]) boundaries.push(i);
  const current = keys.length ? keys[keys.length - 1] : null;
  return { keys, boundaries, current, stale: keys.map((key) => key !== current) };
}

// Branch identity is a colour, not a sort key: the same branch keeps one hue.
export function branchColor(name) {
  return sessionColor(`branch:${name || '—'}`);
}

// History is a DAG, not a clock. Points are ordered so a plotted parent always
// precedes its children; unrelated history keeps the incoming chronological
// order as the tie-break.
export function topoOrder(points) {
  const byCommit = new Map();
  points.forEach((point, index) => {
    const id = point.record?.commit_id;
    if (id && !byCommit.has(id)) byCommit.set(id, index);
  });
  const parents = points.map((point) => (point.record?.parents ?? [])
    .map((id) => byCommit.get(id))
    .filter((index) => index !== undefined));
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

// Parent edges, falling back to the same branch and then the previous point so
// a shallow or partially plotted history still draws a walkable line.
export function branchEdges(points) {
  const byCommit = new Map();
  points.forEach((point, index) => {
    const id = point.record?.commit_id;
    if (id && !byCommit.has(id)) byCommit.set(id, index);
  });
  const lastOnBranch = new Map();
  const edges = [];
  points.forEach((point, index) => {
    const record = point.record ?? {};
    const branch = record.branch || '';
    const plottedParents = (record.parents ?? []).map((id) => byCommit.get(id))
      .filter((parent) => parent !== undefined && parent < index);
    const source = plottedParents.length > 0
      ? plottedParents[0]
      : lastOnBranch.has(branch) ? lastOnBranch.get(branch) : index > 0 ? index - 1 : -1;
    for (const parent of plottedParents) edges.push({ from: parent, to: index, branch });
    if (plottedParents.length === 0 && source >= 0) edges.push({ from: source, to: index, branch });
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
 * Running best of Y in history order, aligned with `points`. Ineligible points
 * neither set nor reset the best; `best` is the index of the overall winner.
 */
export function bestSoFar(points, goal) {
  const series = new Array(points.length).fill(null);
  if (goal !== 'minimize' && goal !== 'maximize') return { series, best: -1 };
  const order = points.map((_, i) => i).sort((a, b) => points[a].order - points[b].order);
  let best = -1;
  for (const i of order) {
    const { y, record } = points[i];
    if (eligibleRecord(record) && typeof y === 'number' && Number.isFinite(y) && (best < 0 || better(goal, y, points[best].y))) best = i;
    series[i] = best < 0 ? null : points[best].y;
  }
  return { series, best };
}

/**
 * Two-dimensional Pareto frontier of the plotted points, returned as point
 * indices sorted by X. The snapshot frontier spans every objective and is not
 * the frontier of the two axes on screen.
 */
export function frontier2d(points, goalX, goalY) {
  const goals = [goalX, goalY];
  if (!goals.every((goal) => goal === 'minimize' || goal === 'maximize')) return [];
  const sign = goals.map((goal) => (goal === 'maximize' ? -1 : 1));
  const candidates = [];
  points.forEach((point, i) => {
    if (eligibleRecord(point.record) && Number.isFinite(point.x) && Number.isFinite(point.y)) candidates.push({ i, v: [point.x * sign[0], point.y * sign[1]] });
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
