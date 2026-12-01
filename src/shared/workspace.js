import { archiveCss, createRecordArchive } from './record-archive.js';
import { skins, motions, effectiveMotion, readPreference, writePreference } from './appearance.js';
import { workspaceCss } from './workspace-style.js';

const views = ['line', 'scatter', 'archive'];
const marks = { native: '◒', lab: '⌖', paper: '¶', market: '▮' };
const reduceQuery = '(prefers-reduced-motion: reduce)';

export function createWorkspace(React, Chart) {
  const h = React.createElement;
  const Archive = createRecordArchive(React);

  function Preview({ skin }) {
    if (skin === 'lab') {
      return h('svg', { viewBox: '0 0 84 38', 'aria-hidden': true },
        h('rect', { x: 1, y: 1, width: 82, height: 36, rx: 3, fill: '#04160d', stroke: '#2a7a52', strokeWidth: 1 }),
        h('path', { d: 'M1 10H83 M1 19H83 M1 28H83 M21 1V37 M42 1V37 M63 1V37', stroke: '#1f5e3e', strokeWidth: 0.7, strokeDasharray: '1 2' }),
        h('path', { d: 'M6 27 H24 V16 H54 V10 H78', fill: 'none', stroke: '#ffc53d', strokeWidth: 1.2 }),
        h('path', { d: 'M6 27 L20 22 L35 25 L54 10 L76 13', fill: 'none', stroke: '#3dff8f', strokeWidth: 1.8 }),
        h('path', { d: 'M54 3V17 M47 10H61', stroke: '#eafff3', strokeWidth: 1, strokeDasharray: '2 1' }));
    }
    if (skin === 'paper') {
      return h('svg', { viewBox: '0 0 84 38', 'aria-hidden': true },
        h('rect', { x: 1, y: 1, width: 82, height: 36, rx: 2, fill: '#fcf7e8', stroke: '#cbbda0', strokeWidth: 1 }),
        h('path', { d: 'M1 10H83 M1 19H83 M1 28H83', stroke: '#9ab6d9', strokeWidth: 0.7 }),
        h('path', { d: 'M13 1V37', stroke: '#d46a70', strokeWidth: 1 }),
        h('path', { d: 'M17 27 L54 11 L77 11', fill: 'none', stroke: '#ffe14d', strokeWidth: 5, strokeLinecap: 'round', opacity: 0.75 }),
        h('path', { d: 'M17 28 L30 20 L42 23 L55 11 L76 14', fill: 'none', stroke: '#1f43b0', strokeWidth: 1.5, strokeLinecap: 'round' }),
        h('circle', { cx: 55, cy: 11, r: 4.5, fill: 'none', stroke: '#c7303a', strokeWidth: 1.3 }));
    }
    if (skin === 'market') {
      return h('svg', { viewBox: '0 0 84 38', 'aria-hidden': true },
        h('rect', { x: 1, y: 1, width: 82, height: 36, rx: 3, fill: '#131722', stroke: '#2a2e39', strokeWidth: 1 }),
        h('path', { d: 'M1 12H83 M1 25H83 M28 1V37 M56 1V37', stroke: '#1e222d', strokeWidth: 0.8 }),
        h('path', { d: 'M14 20V32 M28 15V29 M42 17V28 M56 8V22 M70 10V20', stroke: '#787b86', strokeWidth: 1 }),
        h('rect', { x: 11, y: 23, width: 6, height: 6, fill: '#ef5350' }),
        h('rect', { x: 25, y: 18, width: 6, height: 8, fill: '#26a69a' }),
        h('rect', { x: 39, y: 20, width: 6, height: 5, fill: '#ef5350' }),
        h('rect', { x: 53, y: 11, width: 6, height: 9, fill: '#26a69a' }),
        h('rect', { x: 67, y: 13, width: 6, height: 5, fill: '#26a69a' }),
        h('path', { d: 'M10 27 L28 22 L42 23 L56 14 L74 13', fill: 'none', stroke: '#f0b90b', strokeWidth: 1.1 }));
    }
    return h('svg', { viewBox: '0 0 84 38', 'aria-hidden': true },
      h('path', { d: 'M6 11H78 M6 20H78 M6 29H78', stroke: 'currentColor', opacity: 0.16 }),
      h('path', { d: 'M6 27 H26 V18 H54 V10 H78', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5 }),
      h('path', { d: 'M6 27 L22 19 L38 22 L54 10 L76 13', fill: 'none', stroke: 'currentColor', strokeWidth: 1.2, opacity: 0.45 }),
      h('circle', { cx: 54, cy: 10, r: 2.8, fill: 'currentColor' }));
  }

  function usePreference(name) {
    const [value, set] = React.useState(() => readPreference(name));
    return [value, next => { set(next); writePreference(name, next); }];
  }
  function useReducedMotion() {
    const query = React.useMemo(() => globalThis.matchMedia?.(reduceQuery), []);
    const [reduced, set] = React.useState(() => !!query?.matches);
    React.useEffect(() => {
      if (!query) return;
      const sync = () => set(query.matches);
      query.addEventListener('change', sync); sync();
      return () => query.removeEventListener('change', sync);
    }, [query]);
    return reduced;
  }

  return function Workspace({ data, t, scope, setScope, stale, loading, failure }) {
    const [view, setView] = React.useState('line');
    const [mode, setMode] = React.useState('line');
    const [selectedId, select] = React.useState(null);
    const [cue, setCue] = React.useState(0);
    const [locate, setLocate] = React.useState(null);
    const [looks, setLooks] = React.useState(false);
    const [skin, setSkin] = usePreference('skin');
    const [motionPref, setMotion] = usePreference('motion');
    const [marketPalette, setMarketPalette] = usePreference('marketPalette');
    const reduced = useReducedMotion();
    const motion = effectiveMotion(motionPref, reduced);
    const chartPane = React.useRef(null);
    const records = data.records || [];
    const frontier = React.useMemo(() => new Set(data.frontier || []), [data.frontier]);
    const running = data.active_runs?.length || 0;
    const warn = Boolean(stale || data.partial_scope);
    function navigate(next) { if (next !== 'archive') setMode(next); setView(next); }
    function onSelect(id) { select(id); if (id) setCue(n => n + 1); }
    function onDetails(id) { select(id); setLocate(prev => ({ id, seq: (prev?.seq || 0) + 1 })); navigate('archive'); }
    const returning = React.useRef(false);
    function onShowChart(id) { returning.current = true; onSelect(id); navigate(mode); }
    React.useLayoutEffect(() => {
      if (!returning.current || view === 'archive') return;
      returning.current = false;
      const pane = chartPane.current;
      pane?.focus({ preventScroll: true });
      pane?.querySelector('.ms-read, .ms-screen')?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    }, [view]);

    const switchScope = (next) => {
      if (next === scope) return;
      select(null);
      setLocate(null);
      setScope(next);
    };

    return h('section', { className: 'ms-workspace', 'data-skin': skin, 'data-market-palette': marketPalette, 'data-motion': motion, 'aria-label': 'Milestone' },
      h('style', null, workspaceCss + archiveCss),
      h('header', { className: 'ms-top' },
        h('span', { className: 'ms-mark', 'aria-hidden': true }, marks[skin]),
        h('div', { className: 'ms-byline' },
          skin !== 'native' && h('span', { className: 'ms-edition' }, t('ui.' + skin)),
          h('strong', { title: data.project }, data.project)),
        h('div', { className: 'ms-actions' },
          running > 0 && h('span', { className: 'ms-live', role: 'status', title: t('meta.running', { count: running }) }, `● ${running}`),
          h('div', { className: 'ms-scope', role: 'group', 'aria-label': t('ui.scope') },
            ...['repo', 'session'].map(s => h('button', {
              type: 'button', key: s, 'aria-pressed': scope === s, title: t('scope.' + s),
              onClick: () => switchScope(s),
            }, t(`scope.${s}Short`)))),
          h('details', { className: 'ms-info', 'data-warn': warn || undefined },
            h('summary', { 'aria-label': t('ui.info'), title: stale ? t('ui.stale') : t('ui.info') }, 'ⓘ'),
            h('div', { className: 'ms-info-pop' },
              h('dl', null,
                data.preset && h(React.Fragment, null, h('dt', null, t('meta.preset')), h('dd', null, data.preset)),
                h('dt', null, t('meta.head')), h('dd', null, h('code', null, data.head?.slice(0, 7) || t('meta.commit'))),
                h('dt', null, 'Baseline'), h('dd', null, h('code', null, data.baseline_id || '—')),
                (data.sessions?.length || 0) > 1 && h(React.Fragment, null, h('dt', null, 'Sessions'), h('dd', null, String(data.sessions.length)))),
              stale && h('p', { role: 'status', className: 'ms-warn' }, t('ui.stale')),
              data.partial_scope && h('p', { role: 'status', className: 'ms-warn' }, t(scope === 'session' ? 'scope.partial' : 'scope.partialRepo')))),
          h('button', {
            type: 'button', className: 'ms-gear', 'aria-label': t('ui.looks'), title: t('ui.looks'),
            'aria-expanded': looks, onClick: () => setLooks(!looks),
          }, '⚙'))),
      looks && h('section', { className: 'ms-customize', 'aria-label': t('ui.looks') },
        h('div', { className: 'ms-looks', role: 'group', 'aria-label': t('ui.styles') }, ...skins.map(value =>
          h('button', { type: 'button', key: value, 'data-preview': value, 'aria-pressed': skin === value, onClick: () => setSkin(value) },
            h(Preview, { skin: value }), h('b', null, skin === value ? '✓ ' : '', t('ui.' + value))))),
        h('label', { className: 'ms-motion' }, t('ui.motion'), h('select', { value: motionPref, onChange: e => setMotion(e.target.value) },
          ...motions.map(v => h('option', { key: v, value: v }, t('motion.' + v))))),
        h('small', { role: 'status' }, reduced ? t('motion.reduced') : t('motion.hint.' + motion))),
      h('div', { className: 'ms-nav', role: 'group', 'aria-label': t('ui.views'), style: { '--ms-index': views.indexOf(view) } },
        h('span', { className: 'ms-track', 'aria-hidden': true }), ...views.map((v, idx) => h('button', {
          type: 'button', key: v, 'aria-pressed': v === view, onClick: () => navigate(v),
        }, skin === 'lab' ? `F${idx + 1} ` : '', t('ui.' + v), v === 'archive' && !loading ? ` · ${records.length}` : ''))),
      (failure || loading || !records.length) && h('p', { role: failure ? 'alert' : 'status' }, failure || t(loading ? 'loading' : scope === 'session' ? 'empty.sessionRecords' : 'empty.records')),
      h('section', { hidden: view === 'archive' || loading || !records.length, className: 'ms-pane', ref: chartPane, tabIndex: -1, 'aria-label': t('ui.' + mode) },
        h(Chart, { data, t, mode, selectedId, onSelect, onDetails, skin, motion, cue, marketPalette, setMarketPalette })),
      h('section', { hidden: view !== 'archive' || loading || !records.length, className: 'ms-pane', 'aria-label': t('ui.archive') },
        h(Archive, { key: scope, records, metrics: data.metrics, objectives: data.objectives, epochs: data.metric_epochs, frontier, t, selectedId, locate, onShowChart, skin, motion, marketPalette })),
    );
  };
}
