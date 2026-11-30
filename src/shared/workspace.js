import { archiveCss, createRecordArchive } from './record-archive.js';
import { skins, motions, effectiveMotion, readPreference, writePreference } from './appearance.js';
import { workspaceCss } from './workspace-style.js';

const views = ['line', 'scatter', 'archive'];
const marks = { native: '◒', lab: '⌖', paper: '¶' };
const reduceQuery = '(prefers-reduced-motion: reduce)';

export function createWorkspace(React, Chart) {
  const h = React.createElement;
  const Archive = createRecordArchive(React);

  function Preview({ skin }) {
    const path = (d, props) => h('path', { d, fill: 'none', stroke: 'currentColor', ...props });
    const trace = 'M5 27 L22 18 L36 21 L51 9 L72 12';
    return h('svg', { viewBox: '0 0 78 34', 'aria-hidden': true },
      skin === 'lab' && path('M5 7H73 M5 17H73 M5 27H73 M16 2V32 M34 2V32 M52 2V32 M70 2V32', {opacity:.3}),
      skin === 'paper' && path('M10 2V31 M4 11H74 M4 20H74 M4 29H74', {opacity:.25}),
      path(trace, {strokeWidth: skin === 'paper' ? 1.3 : 2}),
      skin === 'lab' ? path('M51 2V16 M44 9H58', {strokeWidth:2}) : h('circle', {cx:51, cy:9, r:2.5, fill:'currentColor'}),
      skin === 'paper' && path('M49 11l-7 15h-14', {strokeDasharray:'2 1'}));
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
    const reduced = useReducedMotion();
    const motion = effectiveMotion(motionPref, reduced);
    const chartPane = React.useRef(null);
    const records = data.records || [];
    const frontier = React.useMemo(() => new Set(data.frontier || []), [data.frontier]);
    const running = data.active_runs?.length || 0;
    function navigate(next) { if (next !== 'archive') setMode(next); setView(next); }
    function onSelect(id) { select(id); setCue(n => n + 1); }
    function onDetails(id) { select(id); setLocate(prev => ({id, seq: (prev?.seq || 0) + 1})); navigate('archive'); }
    const returning = React.useRef(false);
    function onShowChart(id) { returning.current = true; onSelect(id); navigate(mode); }
    React.useLayoutEffect(() => {
      if (!returning.current || view === 'archive') return;
      returning.current = false;
      const pane = chartPane.current;
      pane?.focus({preventScroll:true});
      pane?.querySelector('.ms-plot-head')?.scrollIntoView({block:'nearest', behavior:'instant'});
    }, [view]);

    return h('section', {className:'ms-workspace', 'data-skin':skin, 'data-motion':motion, 'aria-label':'Milestone'},
      h('style', null, workspaceCss + archiveCss),
      h('header', {className:'ms-top'},
        h('span', {className:'ms-mark', 'aria-hidden':true}, marks[skin]),
        h('div', {className:'ms-byline'}, h('span', {className:'ms-edition'}, t('ui.'+skin)), h('strong', null, data.project)),
        h('button', {type:'button', 'aria-expanded':looks, onClick:()=>setLooks(!looks)}, t('ui.looks'), looks ? ' ▴' : ' ▾')),
      looks && h('section', {className:'ms-customize', 'aria-label':t('ui.looks')},
        h('div', {className:'ms-looks', role:'group', 'aria-label':t('ui.styles')}, ...skins.map(value =>
          h('button', {type:'button', key:value, 'data-preview':value, 'aria-pressed':skin===value, onClick:()=>setSkin(value)},
            h(Preview, {skin:value}), h('b', null, skin===value ? '✓ ' : '', t('ui.'+value))))),
        h('label', {className:'ms-motion'}, t('ui.motion'), h('select', {value:motionPref, onChange:e=>setMotion(e.target.value)},
          ...motions.map(v => h('option', {key:v,value:v}, t('motion.'+v))))),
        h('small', {role:'status'}, reduced ? t('motion.reduced') : t('motion.hint.'+motion))),
      h('div', {className:'ms-meta'},
        h('select', {value:scope, 'aria-label':t('ui.scope'), onChange:e=>{select(null);setLocate(null);setScope(e.target.value);}},
          ...['repo','session'].map(s=>h('option',{key:s,value:s},t('scope.'+s)))),
        data.preset, h('code',null,data.head?.slice(0,7)||t('meta.commit')),
        h('span',null,t('meta.baseline',{id:data.baseline_id||'—'})), running>0 && h('span',null,t('meta.running',{count:running}))),
      stale && h('small',{role:'status'},t('ui.stale')),
      data.partial_scope && h('small',{role:'status'},t(scope === 'session' ? 'scope.partial' : 'scope.partialRepo')),
      h('div',{className:'ms-nav',role:'group','aria-label':t('ui.views'), style:{'--ms-index':views.indexOf(view)}},
        h('span',{className:'ms-track','aria-hidden':true}), ...views.map(v=>h('button',{
          type:'button',key:v,'aria-pressed':v===view,onClick:()=>navigate(v)},t('ui.'+v),v==='archive'&&!loading?` · ${records.length}`:''))),
      (failure || loading || !records.length) && h('p',{role:failure ? 'alert' : 'status'},failure || t(loading ? 'loading' : scope==='session' ? 'empty.sessionRecords' : 'empty.records')),
      h('section',{hidden:view==='archive'||loading||!records.length,className:'ms-pane',ref:chartPane,tabIndex:-1,'aria-label':t('ui.'+mode)},
        h(Chart,{data,t,mode,selectedId,onSelect,onDetails,skin,motion,cue})),
      h('section',{hidden:view!=='archive'||loading||!records.length,className:'ms-pane','aria-label':t('ui.archive')},
        h(Archive,{key:scope,records,frontier,t,selectedId,locate,onShowChart,skin,motion})),
    );
  };
}
