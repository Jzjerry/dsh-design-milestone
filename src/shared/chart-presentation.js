// Points remain in canvas dataset order; arrows only follow a known session's history.
export function scatterLinks(points, branchColor) {
  const previous = new Map();
  const links = [];
  points.forEach(({ record }, to) => {
    const id = record.session_id;
    if (!id) return;
    if (previous.has(id)) links.push({ from: previous.get(id), to, color: branchColor(record.branch || '') });
    previous.set(id, to);
  });
  return links;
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
