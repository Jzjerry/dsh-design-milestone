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

// The host's ThemePresenter writes the resolved scheme and token overrides to body.
export function observeChartTheme(doc, onChange) {
  const observer = new doc.defaultView.MutationObserver(onChange);
  observer.observe(doc.body, { attributes: true, attributeFilter: ['data-ds-dark-theme', 'style'] });
  return () => observer.disconnect();
}
