import { archiveCss, createRecordArchive } from './record-archive.js';

const skins = ['native', 'lab', 'paper'];
const pref = 'dsh.milestone.appearance';
function savedSkin() {
  try { const value = localStorage.getItem(pref); return skins.includes(value) ? value : 'native'; }
  catch { return 'native'; }
}
const css = `
.ms-workspace{--ms-accent:var(--dsw-alias-brand-primary);--ms-surface:var(--dsw-alias-bg-layer-1);--ms-line:var(--dsw-alias-border-l1);height:100%;min-height:0;box-sizing:border-box;display:flex;flex-direction:column;overflow:auto;gap:9px;padding:12px;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base);font-size:12px}
.ms-workspace[data-skin=paper]{background:color-mix(in srgb,var(--dsw-alias-bg-base) 94%,var(--dsw-alias-state-warn-primary));line-height:1.6}
.ms-workspace[data-skin=lab]{font-variant-numeric:tabular-nums;gap:6px;font-family:ui-monospace,monospace}
.ms-workspace [hidden]{display:none!important}.ms-workspace :focus-visible{outline:2px solid var(--ms-accent);outline-offset:1px}.ms-workspace button{cursor:pointer}.ms-workspace button:disabled{cursor:default}
.ms-top,.ms-meta{display:flex;align-items:center;flex-wrap:wrap;gap:7px}.ms-top strong{font-size:15px;overflow-wrap:anywhere;flex:1}.ms-meta{color:var(--dsw-alias-label-secondary);font-size:11px}.ms-top button,.ms-meta select,.ms-looks button,.ms-nav button{color:inherit;background:var(--ms-surface);border:1px solid var(--ms-line);border-radius:6px;padding:4px 7px;font:inherit}.ms-meta select{max-width:100%}
.ms-nav,.ms-looks{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px}.ms-nav{background:var(--ms-surface);padding:3px;border:1px solid var(--ms-line);border-radius:9px}.ms-nav button{border-color:transparent;background:transparent;min-height:30px}.ms-nav button[aria-pressed=true],.ms-looks button[aria-pressed=true]{font-weight:650;border-color:var(--ms-accent);background:var(--dsw-alias-bg-layer-2)}.ms-nav button[aria-pressed=true]{box-shadow:inset 0 -2px var(--dsw-alias-label-primary)}.ms-looks button[aria-pressed=true]::before{content:'✓';float:right;color:var(--dsw-alias-label-primary)}.ms-nav button,.ms-looks button{transition:background-color 140ms,border-color 140ms}
.ms-looks button{min-width:0;text-align:start;overflow-wrap:anywhere}.ms-looks svg{display:block;width:100%;height:22px;color:var(--ms-accent)}.ms-looks small{display:block;font:8px ui-monospace,monospace;color:var(--dsw-alias-state-success-primary)}.ms-looks [data-preview=lab]{font-family:monospace;border-radius:2px}.ms-looks [data-preview=paper]{background:color-mix(in srgb,var(--ms-surface) 90%,var(--dsw-alias-state-warn-primary));font-family:serif}
.ms-pane{min-height:0;overflow:auto;flex:1 1 auto;padding:2px}.ms-workspace>*:not(.ms-pane){flex-shrink:0}@media(prefers-reduced-motion:reduce){.ms-workspace *{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
`;

export function createWorkspace(React, Chart) {
  const h = React.createElement;
  const Archive = createRecordArchive(React);
  return function Workspace({ data, t, scope, setScope, stale }) {
    const [view, setView] = React.useState('line');
    const [mode, setMode] = React.useState('line');
    const [selectedId, select] = React.useState(null);
    const [locate, setLocate] = React.useState(null);
    const [looks, setLooks] = React.useState(false);
    const [skin, setSkin] = React.useState(savedSkin);
    const chartPane = React.useRef(null);
    const records = data.records || [];
    const frontier = React.useMemo(() => new Set(data.frontier || []), [data.frontier]);
    function navigate(next) { if (next !== 'archive') setMode(next); setView(next); }
    function onDetails(id) { select(id); setLocate(prev => ({id, seq: (prev?.seq || 0) + 1})); navigate('archive'); }
    function onShowChart(id) { select(id); navigate(mode); requestAnimationFrame(() => chartPane.current?.focus()); }
    function choose(value) { setSkin(value); try { localStorage.setItem(pref,value); } catch { /* Private browsing: keep session preference. */ } }
    const running = data.active_runs?.length || 0;
    return h('section', {className:'ms-workspace','data-skin':skin,'aria-label':'Milestone'}, h('style',null,css+archiveCss),
      h('header',{className:'ms-top'},h('strong',null,data.project),h('button',{type:'button','aria-expanded':looks,onClick:()=>setLooks(!looks)},'◐ ',t('ui.looks'))),
      looks && h('div',{className:'ms-looks',role:'group','aria-label':t('ui.looks')},...skins.map(value=>h('button',{type:'button',key:value,'data-preview':value,'aria-pressed':skin===value,onClick:()=>choose(value)},
        h('svg',{viewBox:'0 0 68 22','aria-hidden':true},h('path',{d:'M1 17 L18 10 L31 13 L48 5 L67 8',fill:'none',stroke:'currentColor',strokeWidth:2}),h('circle',{cx:48,cy:5,r:3,fill:'currentColor'})),h('small',{'aria-hidden':true},'VERIFIED'),t('ui.'+value)))),
      h('div',{className:'ms-meta'},h('select',{value:scope,'aria-label':t('ui.scope'),onChange:e=>setScope(e.target.value)},...['repo','session'].map(s=>h('option',{key:s,value:s},t('scope.'+s)))),data.preset,h('code',null,data.head?.slice(0,7)||t('meta.commit')),h('span',null,t('meta.baseline',{id:data.baseline_id||'—'})),running>0&&h('span',null,t('meta.running',{count:running}))),
      stale && h('small',{role:'status'},t('ui.stale')),
      h('div',{className:'ms-nav',role:'group','aria-label':t('ui.views')},...['line','scatter','archive'].map(v=>h('button',{type:'button',key:v,'aria-pressed':v===view,onClick:()=>navigate(v)},t('ui.'+v),v==='archive'?` · ${records.length}`:''))),
      h('section',{hidden:view==='archive',className:'ms-pane',ref:chartPane,tabIndex:-1,'aria-label':t('ui.'+mode)},h(Chart,{data,t,mode,selectedId,onSelect:select,onDetails,skin})),
      h('section',{hidden:view!=='archive',className:'ms-pane','aria-label':t('ui.archive')},h(Archive,{records,frontier,t,selectedId,locate,onShowChart})),
    );
  };
}
