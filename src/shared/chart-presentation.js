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

export function cueDuration(previous, cue, motion, reduced) {
  return Number.isFinite(cue) && cue > previous && !reduced ? ({ light: 240, vivid: 420 }[motion] || 0) : 0;
}

// The host's ThemePresenter writes the resolved scheme and token overrides to body.
export function observeChartTheme(doc, onChange) {
  const observer = new doc.defaultView.MutationObserver(onChange);
  observer.observe(doc.body, { attributes: true, attributeFilter: ['data-ds-dark-theme', 'style'] });
  return () => observer.disconnect();
}
