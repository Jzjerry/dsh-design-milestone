// Keys are merged into the panel's locale dictionaries by the client.
const copy = {
  search: ['Search records', '搜索记录'], hint: ['Commit, branch, metric, note…', '提交、分支、指标、备注…'],
  clear: ['Clear search', '清空搜索'], empty: ['No matching records.', '没有匹配的记录。'],
  range: ['{start}–{end} of {total} records', '第 {start}–{end} 条，共 {total} 条'],
  pages: ['Archive pages', '归档分页'], prev: ['Previous', '上一页'], next: ['Next', '下一页'],
  page: ['Page {page} of {pages}', '第 {page} / {pages} 页'], group: ['{count} on this page', '本页 {count} 条'],
  record: ['Record', '记录'], chart: ['Show in chart', '在图中查看'], metrics: ['Metrics', '指标'],
  trust: ['Trust', '信任等级'], constraints: ['Constraints', '约束'], pass: ['Passed', '通过'], fail: ['Failed', '失败'],
  failed: ['Failed constraints', '未通过的约束'], warnings: ['Warnings', '警告'], none: ['None', '无'],
  unknown: ['Not provided', '未提供'], isolation: ['Isolation', '隔离模式'], sandbox: ['Sandbox enforcement', '沙箱约束'],
  hypothesis: ['Hypothesis', '假设'], observation: ['Observation', '观察'], commit: ['Commit', '提交'],
  commitMessage: ['Commit message', '提交说明'],
  branch: ['Branch', '分支'], date: ['Committed at', '提交时间'], hash: ['Record hash', '记录哈希'],
  missing: ['The requested record is not in this archive.', '当前归档中没有要定位的记录。'],
  back: ['Back to previous results', '返回之前的结果'],
  runs: ['Runs', '评估数'], notebook: ['Experiment notes', '实验手记'], untitled: ['Untitled experiment', '未命名实验'],
  located: ['Located from chart', '来自图表的定位'], check: ['Unknown', '未知'], log: ['Instrument log', '仪器日志'],
};
const dictionary = (i) => Object.fromEntries(Object.entries(copy).map(([k, v]) => [`archive.${k}`, v[i]]));
export const archiveLabels = { en: dictionary(0), 'zh-CN': dictionary(1) };

export const archiveCss = `
.ms-archive { --arc-line:var(--ms-line,var(--dsw-alias-border-l1,currentColor)); --arc-accent:var(--ms-accent,var(--dsw-alias-brand-primary,Highlight)); display:grid; gap:.7rem; align-content:start; min-width:0; overflow-wrap:anywhere; }
.ms-archive * { box-sizing:border-box; }
.ms-archive button,.ms-archive input { font:inherit; color:inherit; background:transparent; border:1px solid var(--arc-line); border-radius:.4rem; min-width:0; padding:.38rem .55rem; }
.ms-archive input { background:var(--ms-surface,var(--dsw-alias-bg-layer-1)); }
.ms-archive input::placeholder { color:var(--ms-muted,var(--dsw-alias-label-secondary)); opacity:1; }
.ms-archive button { cursor:pointer; white-space:normal; overflow-wrap:anywhere; }
.ms-archive button:disabled { opacity:.45; cursor:default; }
.ms-archive :is(button,input):focus-visible { outline:2px solid var(--arc-accent); outline-offset:1px; }
.ms-archive .arc-heading:focus-visible { outline-offset:-3px; }
.ms-archive button:not(:disabled):hover { background:var(--ms-accent-soft,var(--dsw-alias-bg-layer-2,transparent)); }
.ms-archive .arc-search,.ms-archive nav { display:flex; align-items:center; flex-wrap:wrap; gap:.4rem; }
.ms-archive .arc-search input { flex:1 1 9rem; min-height:32px; }
.ms-archive>[role=status] { color:var(--ms-muted,var(--dsw-alias-label-secondary)); font-size:.92em; }
.ms-archive .arc-group { border:1px solid var(--arc-line); border-radius:.65rem; min-width:0; overflow:hidden; background:var(--ms-surface,var(--dsw-alias-bg-layer-1)); box-shadow:0 1px 3px var(--ms-shadow,transparent); }
.ms-archive .arc-heading,.ms-archive .arc-summary { display:flex; align-items:center; gap:.45rem; flex-wrap:wrap; width:100%; text-align:start; border:0; }
.ms-archive .arc-heading { padding:.55rem .65rem; }
.ms-archive .arc-summary b { padding:.08rem .35rem; border:1px solid color-mix(in srgb,var(--arc-line) 55%,var(--arc-accent)); border-radius:999px; color:var(--arc-accent); font:650 .72em/1.4 ui-monospace,monospace; letter-spacing:.025em; }
.ms-archive .arc-count { margin-inline-start:auto; color:var(--ms-muted,var(--dsw-alias-label-secondary)); font-size:.9em; }
.ms-archive .arc-run { padding:.25rem; border-top:1px solid var(--arc-line); }
.ms-archive .arc-run[data-selected=true] { background:var(--ms-accent-soft,var(--dsw-alias-bg-layer-2)); box-shadow:inset 3px 0 var(--arc-accent); }
.ms-archive .arc-detail { margin:0 .25rem .3rem; padding:.55rem .65rem; border-radius:.4rem; background:color-mix(in srgb,var(--ms-base,var(--dsw-alias-bg-base)) 94%,var(--arc-accent)); }
.ms-archive dl { margin:.3rem 0 .65rem; display:grid; grid-template-columns:minmax(0,.9fr) minmax(0,1.2fr); gap:.35rem .6rem; }
.ms-archive dt { color:var(--ms-muted,var(--dsw-alias-label-secondary,inherit)); }
.ms-archive dd { margin:0; white-space:pre-wrap; }
.ms-archive .arc-warning { border-inline-start:2px solid var(--dsw-alias-state-warn-primary,currentColor); padding-inline-start:.55rem; }
.ms-archive ul { margin:.25rem 0 .6rem; padding-inline-start:1.3rem; white-space:pre-wrap; }
.ms-archive .arc-note { white-space:pre-wrap; margin:.3rem 0 .6rem; }
.ms-archive .arc-origin { color:var(--ms-muted,var(--dsw-alias-label-secondary)); font-size:.85em; }
.ms-archive[data-archive-skin=lab] { gap:.4rem; font-family:ui-monospace,monospace; font-variant-numeric:tabular-nums; }
.ms-archive[data-archive-skin=lab] .arc-group { border-radius:2px; box-shadow:none; background:color-mix(in srgb,var(--ms-surface) 90%,var(--arc-accent)); }
.ms-archive[data-archive-skin=lab] .arc-heading { border-inline-start:2px solid transparent; }
.ms-archive[data-archive-skin=lab] .arc-heading[aria-expanded=true] { border-inline-start-color:var(--arc-accent); background:var(--ms-accent-soft); }
.ms-archive .arc-heading.arc-grid,.ms-archive .arc-columns { display:grid; align-items:center; grid-template-columns:minmax(0,1fr) minmax(3ch,.44fr) minmax(0,.8fr); gap:.35rem; padding:.48rem .55rem; }
.ms-archive .arc-columns { color:var(--arc-accent); border-block:1px solid var(--arc-line); font-size:.78em; font-weight:700; letter-spacing:.06em; text-transform:uppercase; }
.ms-archive .arc-check[data-state=fail] { color:var(--dsw-alias-state-error-primary); }
.ms-archive[data-archive-skin=paper] .arc-group { border:0; border-radius:0; border-inline-start:2px solid var(--arc-accent); box-shadow:none; background:var(--ms-tint); }
.ms-archive[data-archive-skin=paper] .arc-run { border-top-style:dashed; }
.ms-archive .arc-heading.arc-paper { display:grid; grid-template-columns:auto minmax(0,1fr); align-items:start; padding:.6rem .65rem; }
.ms-archive .arc-paper strong,.ms-archive[data-archive-skin=paper] .arc-note { font-family:ui-serif,Georgia,serif; line-height:1.55; }
.ms-archive .arc-paper strong { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow:hidden; font-size:1.12em; }
.ms-archive .arc-byline { grid-column:2; color:var(--ms-muted,var(--dsw-alias-label-secondary)); font-size:.9em; }
.ms-archive .arc-intro { padding-bottom:.3rem; border-bottom:3px double var(--arc-accent); color:var(--arc-accent); font:italic 650 1.05em/1.4 ui-serif,Georgia,serif; }
.ms-archive .arc-run[data-located=true] { border-inline-start:3px solid var(--arc-accent); }
`;

const PAGE_SIZE = 12;
const commitKey = r => r.commit_id || r.commit || r.record_id;
const show = v => v == null ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v);
const warningsOf = r => r.warnings ?? r.provenance?.warnings;
function indexRecords(records) {
  const groups = new Map();
  for (let i = records.length - 1; i >= 0; i--) {
    const r = records[i], k = commitKey(r);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push({ r, k, text: [r.commit, r.commit_id, r.record_id, r.branch, r.trust_level, r.isolation, r.commit_message,
      r.hypothesis, r.observation, r.failed_constraints, warningsOf(r), r.values].map(show).join(' ').toLowerCase() });
  }
  return Array.from(groups.values()).flat();
}

export function constraintState(rows) {
  if (rows.some(r => r.constraints_passed === false || r.failed_constraints?.length)) return 'fail';
  return rows.length && rows.every(r => r.constraints_passed === true) ? 'pass' : 'check';
}

// Called only from an explicit disclosure or a chart location request, never a render/poll.
export function animateArchiveCue(target, motion, locating) {
  if (!target || !['light', 'vivid'].includes(motion)) return;
  const vivid = motion === 'vivid';
  const frames = locating
    ? [{boxShadow:`inset ${vivid ? 8 : 4}px 0 var(--arc-accent)`, transform:vivid ? 'translateX(-4px)' : 'none'}, {boxShadow:'inset 0 0 transparent', transform:'none'}]
    : [{opacity:vivid ? .45 : .8, transform:vivid ? 'translateY(-6px)' : 'none'}, {opacity:1, transform:'none'}];
  return target.animate?.(frames, {duration:vivid ? (locating ? 440 : 240) : 150, easing:'ease-out'});
}

// Count and constraint status describe the whole commit, even across pages/search results.
export function commitSummaries(index) {
  const groups = new Map();
  for (const {k, r} of index) {
    const summary = groups.get(k) ?? { count:0, state:'pass', hypothesis:'' };
    const state = constraintState([r]);
    summary.count++;
    if (state === 'fail' || (summary.state === 'pass' && state === 'check')) summary.state = state;
    if (!summary.hypothesis && r.hypothesis?.trim()) summary.hypothesis = r.hypothesis;
    groups.set(k, summary);
  }
  return groups;
}

export function createRecordArchive(React) {
  const h = React.createElement;
  return function Archive({ records, frontier, t, selectedId, locate, onShowChart, skin = 'native', motion = 'light' }) {
    const [query, setQuery] = React.useState('');
    const [page, setPage] = React.useState(0);
    const [openGroups, setGroups] = React.useState(() => new Set());
    const [detail, setDetail] = React.useState(null);
    const [focusRequest, setFocus] = React.useState(null);
    const [returnPoint, setReturnPoint] = React.useState(null);
    const root = React.useRef(null), lastFocus = React.useRef('search');
    const focusTarget = React.useRef(null), searchInput = React.useRef(null), handled = React.useRef(null);
    const index = React.useMemo(() => indexRecords(records || []), [records]);
    const summaries = React.useMemo(() => commitSummaries(index), [index]);
    const term = query.trim().toLowerCase();
    const matches = React.useMemo(() => term ? index.filter(x => x.text.includes(term)) : index, [index, term]);
    const pages = Math.max(1, Math.ceil(matches.length / PAGE_SIZE)), current = Math.min(pages - 1, page);
    const first = current * PAGE_SIZE, slice = matches.slice(first, first + PAGE_SIZE);
    const groups = new Map();
    for (const x of slice) {
      if (!groups.has(x.k)) groups.set(x.k, []);
      groups.get(x.k).push(x.r);
    }
    const activeCue = React.useRef(null);
    React.useEffect(() => () => activeCue.current?.cancel(), [motion]);
    function cue(node, locating = false) {
      activeCue.current?.cancel();
      activeCue.current = animateArchiveCue(node, motion, locating);
    }
    const id = locate?.id, seq = locate?.seq;
    const absent = Boolean(id && !index.some(x => x.r.record_id === id));
    React.useEffect(() => {
      if (!id || absent || (handled.current?.id === id && handled.current.seq === seq)) return;
      const snapshot = { query, page:current, openGroups, detail, focusKey:lastFocus.current };
      setReturnPoint(prev => prev ?? snapshot);
      let pos = matches.findIndex(x => x.r.record_id === id), source = matches;
      if (pos < 0) { setQuery(''); source = index; pos = source.findIndex(x => x.r.record_id === id); }
      const request = { id, seq };
      handled.current = request;
      setPage(Math.floor(pos / PAGE_SIZE));
      setGroups(prev => new Set(prev).add(source[pos].k));
      setDetail(id);
      setFocus(request);
    }, [id, seq, absent, matches, index, query, current, openGroups, detail]);
    React.useEffect(() => {
      if (!focusRequest) return;
      const target = focusRequest.restore
        ? Array.from(root.current?.querySelectorAll('[data-arc-focus]') ?? []).find(el => !el.disabled && el.dataset.arcFocus === focusRequest.restore) ?? searchInput.current
        : focusTarget.current;
      if (!focusRequest.restore) cue(target?.closest('.arc-run'), true);
      target?.focus({ preventScroll:true });
      target?.scrollIntoView?.({ block:'nearest', inline:'nearest' });
      setFocus(null);
    }, [focusRequest]);
    function restore() {
      setQuery(returnPoint.query);
      setPage(returnPoint.page);
      setGroups(returnPoint.openGroups);
      setDetail(returnPoint.detail);
      setFocus({ restore:returnPoint.focusKey });
      setReturnPoint(null);
    }
    const label = (key, params) => t(`archive.${key}`, params);
    const button = (props, ...children) => h('button', { type:'button', ...props }, ...children);
    const changeQuery = q => { setQuery(q); setPage(0); };
    const pairs = entries => h('dl', null, ...entries.map(([key, val]) => h(React.Fragment, { key }, h('dt', null, key), h('dd', null, show(val)))));
    const warningRows = list => !Array.isArray(list) ? h('p', {className:'arc-note'}, label('unknown')) : list.length
      ? h('ul', {className:'arc-warning'}, ...list.map((w,i) => h('li', { key:i }, show(w))))
      : h('p', {className:'arc-note'}, label('none'));
    function details(r) {
      const metrics = Object.entries(r.values || {});
      const notes = ['hypothesis','observation'].filter(k => r[k]).map(k => h('div',{key:k},h('strong',null,label(k)),h('p',{className:'arc-note'},r[k])));
      return h('div', { className:'arc-detail' },
        ...(skin === 'paper' ? notes : []),
        pairs([['record_id', r.record_id], [label('commitMessage'), r.commit_message || label('unknown')],
          [label('commit'), r.commit_id || r.commit], [label('branch'),r.branch],
          [label('date'),r.committed_at], [label('hash'),r.record_hash], [label('trust'),r.trust_level],
          [label('isolation'),r.isolation], [label('sandbox'),r.sandbox_enforcement],
          [label('constraints'), label(constraintState([r]))]]),
        r.failed_constraints?.length ? h(React.Fragment,null,h('strong',null,label('failed')),warningRows(r.failed_constraints)) : null,
        h('strong',null,label('warnings')), warningRows(warningsOf(r)),
        h('strong',null,label('metrics')), metrics.length ? pairs(metrics) : h('p',null,label('none')),
        ...(skin === 'paper' ? [] : notes),
        button({'data-arc-focus':`chart:${r.record_id}`,onClick:() => onShowChart(r.record_id)},label('chart')));
    }
    function record(r) {
      const open = detail === r.record_id;
      const located = Boolean(returnPoint && open && r.record_id === id);
      return h('div', { key:r.record_id, className:'arc-run', 'data-selected':r.record_id === selectedId, 'data-located':located },
        button({ className:'arc-summary', 'data-arc-focus':`record:${r.record_id}`, 'aria-expanded':open, ref:open ? focusTarget : null,
          onClick:e => { if (!open) cue(e.currentTarget.parentElement); setDetail(open ? null : r.record_id); } }, h('span',{'aria-hidden':true},open ? '▾' : '▸'),
          located && h('span',{className:'arc-origin'},label('located'),' · ',h('code',null,r.commit || r.commit_id?.slice(0,7) || '—')),
          h('span',{title:r.record_id},skin === 'paper' && r.hypothesis ? r.hypothesis : `${label('record')} · ${String(r.record_id).slice(-10)}`),
          h('b',null,r.trust_level), frontier?.has(r.record_id) ? h('span',null,'Pareto') : null,
          r.constraints_passed === false ? h('span',null,label('fail')) : null), open ? details(r) : null);
    }
    function group(k, rows) {
      const open = openGroups.has(k), hash = rows[0].commit || k.slice(0,7);
      const arrow = h('span',{'aria-hidden':true},open ? '▾ ' : '▸ ');
      const branch = rows[0].branch, count = label('group',{count:rows.length});
      const summary = summaries.get(k), state = summary.state;
      let content;
      if (skin === 'lab') content = [h('span',null,arrow,h('code',null,hash)),h('span',{title:count},summary.count),h('span',{className:'arc-check','data-state':state},`${{pass:'✓',fail:'×',check:'?'}[state]} ${label(state)}`)];
      else if (skin === 'paper') content = [arrow,h('strong',null,summary.hypothesis || label('untitled')),h('span',{className:'arc-byline'},h('code',null,hash),' · ',[branch,count].filter(Boolean).join(' · '))];
      else content = [arrow,h('code',null,hash),h('span',null,branch),h('span',{className:'arc-count'},count)];
      return h('div',{key:k,className:'arc-group'}, button({className:`arc-heading ${skin==='lab'?'arc-grid':skin==='paper'?'arc-paper':''}`,'data-arc-focus':`group:${k}`,'aria-expanded':open,onClick:e => {
        if (!open) cue(e.currentTarget.parentElement);
        setGroups(prev => { const next=new Set(prev); if(next.has(k)) next.delete(k); else next.add(k); return next; });
      }}, ...content), open ? rows.map(record) : null);
    }
    return h('section', {className:'ms-archive','data-archive-skin':skin,ref:root,onFocusCapture:e => {
      if (e.target.dataset.arcFocus) lastFocus.current = e.target.dataset.arcFocus;
    }},
      returnPoint && button({onClick:restore},label('back')),
      h('div',{className:'arc-search'},h('input',{type:'search','data-arc-focus':'search',value:query,ref:searchInput,'aria-label':label('search'),placeholder:label('hint'),onChange:e => changeQuery(e.target.value)}),
        query && button({'data-arc-focus':'clear',onClick:() => { changeQuery(''); searchInput.current?.focus(); }},label('clear'))),
      h('div',{role:'status'}, !index.length ? t('empty.records') : !matches.length ? label('empty') : label('range',{start:first+1,end:first+slice.length,total:matches.length})),
      absent && h('div',{role:'status'},label('missing')),
      skin === 'lab' && groups.size > 0 && h('div',{className:'arc-columns','aria-label':label('log')},...[label('commit'),label('runs'),label('constraints')].map(v=>h('span',{key:v},v))),
      skin === 'paper' && groups.size > 0 && h('div',{className:'arc-intro'},label('notebook')),
      ...Array.from(groups, ([k,rows]) => group(k,rows)),
      pages > 1 && h('nav',{'aria-label':label('pages')},button({'data-arc-focus':'prev',disabled:current === 0,onClick:() => setPage(current-1)},label('prev')),
        h('span',null,label('page',{page:current+1,pages})),button({'data-arc-focus':'next',disabled:current+1 === pages,onClick:() => setPage(current+1)},label('next'))));
  };
}
