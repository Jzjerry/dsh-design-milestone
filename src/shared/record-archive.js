import { changeOf, comparableDelta, deltaTone, relativeText } from './chart-presentation.js';
import { metricDefinitionKey } from './pareto.js';

const HAND = `"Segoe Print","Bradley Hand","Chalkboard SE","Comic Neue","Comic Sans MS","Kalam","Caveat",cursive`;
const MONO = 'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace';

// Keys are merged into the panel's locale dictionaries by the client.
const copy = {
  search: ['Search records', '搜索记录'], hint: ['Commit, branch, metric, note…', '提交、分支、指标、备注…'],
  clear: ['Clear', '清空'], empty: ['No matching records.', '没有匹配的记录。'],
  range: ['{start}–{end} of {total}', '第 {start}–{end} / {total} 条'],
  pages: ['Archive pages', '归档分页'], prev: ['Prev', '上一页'], next: ['Next', '下一页'],
  page: ['{page} / {pages}', '{page} / {pages}'], group: ['{count} runs', '{count} 次评估'],
  record: ['Run', '评估'], chart: ['Show in chart →', '在图中查看 →'], metrics: ['Metrics', '指标读数'],
  trust: ['Trust', '信任等级'], constraints: ['Constraints', '约束'], pass: ['Passed', '通过'], fail: ['Failed', '未通过'],
  failed: ['Failed constraints', '未通过的约束'], warnings: ['Warnings', '警告'], none: ['None', '无'],
  unknown: ['Not provided', '未提供'], isolation: ['Isolation', '隔离模式'], sandbox: ['Sandbox enforcement', '沙箱约束'],
  devices: ['Granted devices', '直通设备'],
  hypothesis: ['Hypothesis', '假设'], observation: ['Observation', '观察'], commit: ['Commit', '提交'],
  commitMessage: ['Commit message', '提交说明'],
  branch: ['Branch', '分支'], date: ['Committed at', '提交时间'], hash: ['Record hash', '记录哈希'],
  provenance: ['Provenance & environment', '溯源与环境详情'], telemetry: ['Session cost', '会话开销'],
  steps: ['{count} DSH steps', 'DSH {count} 步'],
  missing: ['The requested record is not in this archive.', '当前归档中没有要定位的记录。'],
  back: ['← Back to search results', '← 返回筛选结果'],
  runs: ['Primary', '主指标'], notebook: ['Experiment logbook', '实验记录簿'], untitled: ['No commit summary', '无提交摘要'],
  located: ['Located', '已定位'], check: ['Unchecked', '未知'], log: ['Capture buffer', '采样缓存'],
  tape: ['Trade tape', '逐笔记录'], vs: ['vs {base}', '相对 {base}'],
  relative: ['Change from {base}: {relative}', '相对 {base} 的变化：{relative}'],
};
const dictionary = (i) => Object.fromEntries(Object.entries(copy).map(([k, v]) => [`archive.${k}`, v[i]]));
export const archiveLabels = { en: dictionary(0), 'zh-CN': dictionary(1) };

export const archiveCss = `
.ms-archive {
  --arc-line:var(--ms-line,rgba(127,127,127,.2)); --arc-strong:var(--ms-line-strong,rgba(127,127,127,.3));
  --arc-accent:var(--ms-accent,#4176e6); --arc-good:var(--dsw-alias-state-success-primary,#2f9e63); --arc-bad:var(--dsw-alias-state-error-primary,#c0392b);
  display:grid; gap:7px; align-content:start; min-width:0; overflow-wrap:anywhere; font-variant-numeric:tabular-nums;
}
.ms-archive * { box-sizing:border-box; }
.ms-archive button,.ms-archive input { font:inherit; color:inherit; background:transparent; border:1px solid var(--arc-strong); border-radius:6px; min-width:0; padding:4px 8px; }
.ms-archive input { background:var(--ms-surface); font-size:11.5px; }
.ms-archive input::placeholder { color:var(--ms-muted); opacity:1; }
.ms-archive button { cursor:pointer; white-space:normal; overflow-wrap:anywhere; }
.ms-archive button:disabled { opacity:.45; cursor:default; }
.ms-archive :is(button,input,summary):focus-visible { outline:2px solid var(--arc-accent); outline-offset:1px; }
.ms-archive .arc-heading:focus-visible { outline-offset:-2px; }
.ms-archive button:not(:disabled):hover { background:var(--ms-accent-soft); }
.ms-archive .arc-top { display:flex; align-items:center; gap:6px; flex-wrap:wrap; }
.ms-archive .arc-search { display:flex; align-items:center; gap:5px; flex:1 1 140px; }
.ms-archive .arc-search input { flex:1 1 8rem; min-height:28px; }
.ms-archive .arc-status { color:var(--ms-muted); font-size:10.5px; margin-inline-start:auto; white-space:nowrap; }
.ms-archive .arc-group { border:1px solid var(--arc-line); border-radius:8px; min-width:0; overflow:hidden; background:var(--ms-surface); }
.ms-archive .arc-heading,.ms-archive .arc-summary { display:flex; align-items:center; gap:6px; width:100%; text-align:start; border:0; border-radius:0; padding:7px 9px; }
.ms-archive .arc-arrow { flex:0 0 10px; color:var(--ms-muted); font-size:10px; }
.ms-archive .arc-hash { flex:0 0 auto; font:600 10.5px/1.3 ${MONO}; padding:1px 5px; border-radius:4px; background:var(--ms-base); border:1px solid var(--arc-line); }
.ms-archive .arc-title { flex:1 1 80px; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; font-weight:550; font-size:11.5px; }
.ms-archive .arc-right { display:inline-flex; align-items:center; gap:5px; margin-inline-start:auto; flex-shrink:0; font-size:11px; }
.ms-archive .arc-val { font:650 11px/1.3 ${MONO}; }
.ms-archive .arc-delta { font:650 10px/1.3 ${MONO}; padding:1px 4px; border-radius:4px; color:var(--ms-muted); }
.ms-archive .arc-delta[data-tone=good] { color:var(--arc-good); background:color-mix(in srgb,var(--arc-good) 13%,transparent); }
.ms-archive .arc-delta[data-tone=bad] { color:var(--arc-bad); background:color-mix(in srgb,var(--arc-bad) 13%,transparent); }
.ms-archive .arc-rel { margin-inline-start:3px; font:600 9.5px/1.3 ${MONO}; opacity:.85; white-space:nowrap; }
.ms-archive .arc-star { color:var(--arc-accent); font-size:11px; font-weight:700; }
.ms-archive .arc-pill { padding:0 5px; border-radius:4px; font:650 9.5px/1.5 ${MONO}; border:1px solid currentColor; color:var(--ms-muted); }
.ms-archive .arc-pill[data-tone=bad] { color:var(--arc-bad); }
.ms-archive .arc-pill[data-tone=warn] { color:var(--dsw-alias-state-warn-primary,#d9822b); }
.ms-archive .arc-pill[data-tone=good] { color:var(--arc-good); }
.ms-archive .arc-count { color:var(--ms-muted); font:600 10px/1.2 ${MONO}; }

.ms-archive .arc-run { border-top:1px solid var(--arc-line); }
.ms-archive .arc-run[data-selected=true] { background:var(--ms-accent-soft); box-shadow:inset 3px 0 var(--arc-accent); }
.ms-archive .arc-run[data-located=true] { box-shadow:inset 3px 0 var(--arc-accent); }
.ms-archive .arc-summary { padding:5px 9px 5px 16px; font-size:11px; }
.ms-archive .arc-time { flex:0 0 auto; color:var(--ms-muted); font:500 10px/1.3 ${MONO}; }
.ms-archive .arc-hyp-line { flex:1 1 60px; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; color:var(--ms-muted); }
.ms-archive .arc-origin { color:var(--arc-accent); font-size:10px; font-weight:650; }

/* Expanded detail: Tier 2 (metrics + notes + issues) then Tier 3 (provenance) */
.ms-archive .arc-detail { margin:0 6px 6px 14px; padding:9px 10px; border:1px solid var(--arc-line); border-radius:6px; background:var(--ms-base); display:grid; gap:8px; font-size:11px; }
.ms-archive .arc-mtable { display:grid; gap:3px; }
.ms-archive .arc-mrow { display:grid; grid-template-columns:minmax(0,1.2fr) auto auto; align-items:baseline; gap:6px; padding:3px 6px; border-radius:4px; background:var(--ms-surface); }
.ms-archive .arc-mrow[data-tone=bad] { background:color-mix(in srgb,var(--arc-bad) 8%,var(--ms-surface)); }
.ms-archive .arc-mname { min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; color:var(--ms-muted); }
.ms-archive .arc-mname small { opacity:.75; margin-inline-start:4px; }
.ms-archive .arc-mval { font:700 11.5px/1.3 ${MONO}; text-align:end; }
.ms-archive .arc-note-box { display:grid; gap:2px; padding-inline-start:7px; border-inline-start:2px solid var(--arc-accent); }
.ms-archive .arc-note-box strong { font-size:9.5px; text-transform:uppercase; letter-spacing:.07em; color:var(--ms-muted); }
.ms-archive .arc-note { white-space:pre-wrap; margin:0; line-height:1.45; }
.ms-archive .arc-warning { margin:0; padding:4px 0 4px 16px; border-inline-start:2px solid var(--dsw-alias-state-warn-primary,#d9822b); color:var(--ms-ink); }
.ms-archive .arc-warning[data-fail] { border-inline-start-color:var(--arc-bad); color:var(--arc-bad); }
.ms-archive .arc-prov { border-top:1px dashed var(--arc-line); padding-top:6px; }
.ms-archive .arc-prov>summary { cursor:pointer; color:var(--ms-muted); font-size:10.5px; font-weight:600; user-select:none; }
.ms-archive .arc-prov dl { margin:6px 0 0; display:grid; grid-template-columns:minmax(0,.8fr) minmax(0,1.3fr); gap:3px 8px; font-size:10.5px; }
.ms-archive .arc-prov dt { color:var(--ms-muted); }
.ms-archive .arc-prov dd { margin:0; white-space:pre-wrap; font-family:${MONO}; font-size:10px; }
.ms-archive .arc-foot { display:flex; justify-content:flex-end; }
.ms-archive .arc-foot button { font-size:11px; font-weight:600; border-color:var(--arc-accent); color:var(--arc-accent); }
.ms-archive nav { display:flex; align-items:center; justify-content:space-between; gap:6px; font-size:11px; color:var(--ms-muted); }

/* ── Signal desk: oscilloscope capture buffer ──────────────────────────── */
.ms-archive[data-archive-skin=lab] {
  --arc-line:#1b4f35; --arc-strong:#2a7a52; --arc-accent:#3dff8f; --arc-good:#3dff8f; --arc-bad:#ff5468;
  gap:5px; padding:8px; border:2px solid #0a0b0c; border-radius:7px; color:#c8f7dc; font-family:${MONO};
  background:radial-gradient(120% 90% at 50% 35%,#092618,#04130b 65%,#020a05);
  box-shadow:inset 0 0 18px rgba(0,0,0,.85),0 0 0 1px #363b40;
}
.ms-archive[data-archive-skin=lab] input { background:#020d07; border-color:#2a7a52; border-radius:2px; color:#d8ffe8; }
.ms-archive[data-archive-skin=lab] button { border-radius:2px; border-color:#2a7a52; }
.ms-archive[data-archive-skin=lab] .arc-columns {
  display:flex; justify-content:space-between; padding:3px 8px; border-block:1px solid #2a7a52;
  color:#5fae80; font-size:9.5px; letter-spacing:.1em; text-transform:uppercase;
}
.ms-archive[data-archive-skin=lab] .arc-group { border-radius:2px; border-color:#1b4f35; background:rgba(4,22,13,.75); }
.ms-archive[data-archive-skin=lab] .arc-heading[aria-expanded=true] { background:#0b2d1c; box-shadow:inset 2px 0 #3dff8f; }
.ms-archive[data-archive-skin=lab] .arc-hash { background:#062314; border-color:#2a7a52; color:#3dff8f; border-radius:2px; }
.ms-archive[data-archive-skin=lab] .arc-star { color:#ffc53d; text-shadow:0 0 5px rgba(255,197,61,.65); }
.ms-archive[data-archive-skin=lab] .arc-detail { background:#020c07; border-color:#2a7a52; border-radius:2px; }
.ms-archive[data-archive-skin=lab] .arc-mrow { background:#061b10; border-radius:1px; }

/* ── Field notes: handwritten lab logbook ──────────────────────────────── */
.ms-archive[data-archive-skin=paper] {
  --arc-line:rgba(31,45,90,.22); --arc-strong:#1f2d5a; --arc-accent:#b82934; --arc-good:#1f7a46; --arc-bad:#b82934;
  gap:8px; color:#1f2d5a;
}
.ms-archive[data-archive-skin=paper] input,.ms-archive[data-archive-skin=paper] .arc-top button,.ms-archive[data-archive-skin=paper] nav button {
  background:rgba(255,253,245,.8); border:1.5px solid #1f2d5a; border-radius:255px 15px 225px 15px/15px 225px 15px 255px; font-family:${HAND};
}
.ms-archive[data-archive-skin=paper] .arc-intro { font:italic 600 12px/1.3 Georgia,ui-serif,serif; color:#b82934; border-bottom:1px solid rgba(184,41,52,.35); padding-bottom:2px; }
.ms-archive[data-archive-skin=paper] .arc-group { border:0; border-bottom:1px dashed rgba(31,45,90,.3); border-radius:0; background:transparent; }
.ms-archive[data-archive-skin=paper] .arc-heading { padding:6px 4px; }
.ms-archive[data-archive-skin=paper] .arc-hash { background:transparent; border:0; border-bottom:1px solid #b82934; border-radius:0; color:#b82934; padding:0 2px; }
.ms-archive[data-archive-skin=paper] .arc-title { font:italic 12.5px/1.35 Georgia,ui-serif,serif; color:#1a2752; }
.ms-archive[data-archive-skin=paper] .arc-val,.ms-archive[data-archive-skin=paper] .arc-delta { font-family:${HAND}; font-size:12.5px; }
.ms-archive[data-archive-skin=paper] .arc-star { color:#1a2752; background:linear-gradient(transparent 45%,rgba(255,225,77,.85) 45%); padding:0 3px; }
.ms-archive[data-archive-skin=paper] .arc-detail {
  background:#fffdf4; border:1px solid #d4c7a8; border-radius:2px;
  box-shadow:2px 5px 12px -5px rgba(60,40,10,.3); font-family:Georgia,ui-serif,serif;
}
.ms-archive[data-archive-skin=paper] .arc-mrow { background:#faf4e2; }
.ms-archive[data-archive-skin=paper] .arc-mval { font-family:${HAND}; font-size:13px; color:#1a2752; }
.ms-archive[data-archive-skin=paper] .arc-foot button { font-family:${HAND}; border-radius:255px 15px 225px 15px/15px 225px 15px 255px; }

/* ── Trading desk: Time & Sales trade tape ─────────────────────────────── */
.ms-archive[data-archive-skin=market] {
  --arc-line:#1e222d; --arc-strong:#2a2e39; --arc-accent:#f0b90b; --arc-good:#26a69a; --arc-bad:#ef5350;
  gap:4px; padding:8px; border:1px solid #2a2e39; border-radius:4px; color:#d1d4dc; font-family:${MONO}; background:#131722;
}
.ms-archive[data-archive-skin=market][data-market-palette=cn] { --arc-good:#ef5350; --arc-bad:#26a69a; }
.ms-archive[data-archive-skin=market] input { background:#0b0e11; border-color:#2a2e39; border-radius:3px; color:#d1d4dc; }
.ms-archive[data-archive-skin=market] button { border-radius:3px; border-color:#2a2e39; }
.ms-archive[data-archive-skin=market] .arc-columns {
  display:flex; justify-content:space-between; padding:4px 8px; border-block:1px solid #2a2e39;
  color:#787b86; font-size:9.5px; letter-spacing:.08em; text-transform:uppercase;
}
.ms-archive[data-archive-skin=market] .arc-group { border-radius:3px; border-color:#1e222d; background:#0f131c; border-inline-start:2px solid #2a2e39; }
.ms-archive[data-archive-skin=market] .arc-group[data-tone=good] { border-inline-start-color:var(--arc-good); }
.ms-archive[data-archive-skin=market] .arc-group[data-tone=bad] { border-inline-start-color:var(--arc-bad); }
.ms-archive[data-archive-skin=market] .arc-hash { background:#1e222d; border-color:#2a2e39; color:#f0b90b; border-radius:2px; }
.ms-archive[data-archive-skin=market] .arc-detail { background:#0b0e11; border-color:#2a2e39; border-radius:3px; }
.ms-archive[data-archive-skin=market] .arc-mrow { background:#131722; border-radius:2px; }
`;

const PAGE_SIZE = 12;
const commitKey = r => r.commit_id || r.commit || r.record_id;
const show = v => v == null ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v);
const warningsOf = r => r.warnings ?? r.provenance?.warnings;
const firstLine = s => String(s || '').split('\n')[0].trim();
const toneArrow = { good: '▲', bad: '▼', flat: '■', neutral: '◆', none: '' };

function fmtNum(v) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return show(v);
  if (Number.isInteger(v)) return String(v);
  const abs = Math.abs(v);
  return v.toFixed(abs >= 100 ? 1 : abs >= 1 ? 2 : 3);
}
const fmtSigned = (v) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${fmtNum(Math.abs(v))}`;

function shortTime(iso) {
  const ms = Date.parse(iso || '');
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms), p = n => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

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
    ? [{ boxShadow: `inset ${vivid ? 8 : 4}px 0 var(--arc-accent)`, transform: vivid ? 'translateX(-4px)' : 'none' }, { boxShadow: 'inset 0 0 transparent', transform: 'none' }]
    : [{ opacity: vivid ? .45 : .8, transform: vivid ? 'translateY(-6px)' : 'none' }, { opacity: 1, transform: 'none' }];
  return target.animate?.(frames, { duration: vivid ? (locating ? 440 : 240) : 150, easing: 'ease-out' });
}

// Count and constraint status describe the whole commit, even across pages/search results.
export function commitSummaries(index) {
  const groups = new Map();
  for (const { k, r } of index) {
    const summary = groups.get(k) ?? { count: 0, state: 'pass', hypothesis: '' };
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
  return function Archive({ records = [], metrics = [], objectives = [], epochs = [], frontier, t, selectedId, locate, onShowChart, skin = 'native', motion = 'light', marketPalette = 'intl' }) {
    const [query, setQuery] = React.useState('');
    const [page, setPage] = React.useState(0);
    const [openGroups, setGroups] = React.useState(() => new Set());
    const [detail, setDetail] = React.useState(null);
    const [focusRequest, setFocus] = React.useState(null);
    const [returnPoint, setReturnPoint] = React.useState(null);
    const root = React.useRef(null), lastFocus = React.useRef('search');
    const focusTarget = React.useRef(null), searchInput = React.useRef(null), handled = React.useRef(null);
    const index = React.useMemo(() => indexRecords(records), [records]);
    const summaries = React.useMemo(() => commitSummaries(index), [index]);
    const byMeta = React.useMemo(() => new Map((metrics || []).map(m => [m.name, m])), [metrics]);
    const primary = React.useMemo(() => (objectives?.[0]?.metric && byMeta.get(objectives[0].metric)) || metrics?.[0] || null, [objectives, byMeta, metrics]);
    const priorById = React.useMemo(() => {
      const map = new Map();
      for (let i = 1; i < records.length; i++) map.set(records[i].record_id, records[i - 1]);
      return map;
    }, [records]);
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
      const snapshot = { query, page: current, openGroups, detail, focusKey: lastFocus.current };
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
      target?.focus({ preventScroll: true });
      target?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      setFocus(null);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [focusRequest]);
    function restore() {
      setQuery(returnPoint.query);
      setPage(returnPoint.page);
      setGroups(returnPoint.openGroups);
      setDetail(returnPoint.detail);
      setFocus({ restore: returnPoint.focusKey });
      setReturnPoint(null);
    }
    const label = (key, params) => t(`archive.${key}`, params);
    const button = (props, ...children) => h('button', { type: 'button', ...props }, ...children);
    const changeQuery = q => { setQuery(q); setPage(0); };

    const metricLabel = (name) => {
      const meta = byMeta.get(name);
      const tr = t(`metric.${name}`);
      const text = tr !== `metric.${name}` ? tr : (meta?.label || name);
      const unitRaw = meta?.unit || '';
      const unitTr = unitRaw ? t(`unit.${unitRaw}`) : '';
      const unit = unitRaw ? (unitTr !== `unit.${unitRaw}` ? unitTr : unitRaw) : '';
      const goal = meta?.goal === 'minimize' ? '↓' : meta?.goal === 'maximize' ? '↑' : '';
      return { text, unit, goal, goalDir: meta?.goal || 'none' };
    };

    const deltaFor = (r, key, goalDir) => {
      const val = r?.values?.[key];
      if (typeof val !== 'number' || !Number.isFinite(val)) return null;
      const meta = byMeta.get(key);
      const epochOpts = { epochs, derived: meta?.kind === 'derived', rawDeps: meta?.raw_deps };
      const strict = comparableDelta(records, r, key, epochOpts);
      if (strict) return { delta: strict.delta, base: strict.record?.values?.[key], tone: deltaTone(strict.delta, goalDir) };
      const prevRecord = priorById.get(r.record_id);
      if (prevRecord && Array.isArray(epochs) && epochs.length > 0) {
        const currDef = metricDefinitionKey(r.baseline_id, epochs, key, epochOpts);
        const prevDef = metricDefinitionKey(prevRecord.baseline_id, epochs, key, epochOpts);
        if (currDef !== prevDef) return null;
      }
      const prev = prevRecord?.values?.[key];
      if (typeof prev === 'number' && Number.isFinite(prev)) {
        const d = val - prev;
        return { delta: d, base: prev, tone: deltaTone(d, goalDir) };
      }
      return null;
    };

    function details(r) {
      const keys = metrics.length ? metrics.map(m => m.name).filter(k => k in (r.values || {})) : Object.keys(r.values || {});
      const warns = warningsOf(r);
      const tel = r.cumulative_telemetry ?? r.telemetry;
      const telSummary = tel && [
        Number.isFinite(tel.turns) ? `${tel.turns} turns` : null,
        Number.isFinite(tel.steps) ? label('steps', { count: tel.steps }) : null,
        Number.isFinite(tel.tokens) ? `${tel.tokens} tok` : null,
        Number.isFinite(tel.elapsed_ms) ? `${(tel.elapsed_ms / 60000).toFixed(1)} min` : null,
      ].filter(Boolean).join(' · ');
      const prov = [
        [label('commit'), r.commit_id || r.commit],
        [label('commitMessage'), r.commit_message || label('unknown')],
        [label('branch'), r.branch],
        [label('date'), r.committed_at],
        [label('trust'), r.trust_level],
        [label('constraints'), label(constraintState([r]))],
        [label('isolation'), r.isolation],
        [label('sandbox'), r.sandbox_enforcement],
        [label('devices'), (r.devices?.length ?? 0) > 0 ? r.devices.join(', ') : label('none')],
        telSummary ? [label('telemetry'), telSummary] : null,
        ['record_id', r.record_id],
        [label('hash'), r.record_hash],
      ].filter(Boolean);

      return h('div', { className: 'arc-detail' },
        keys.length > 0 && h('div', { className: 'arc-mtable', role: 'table', 'aria-label': label('metrics') },
          ...keys.map(k => {
            const info = metricLabel(k);
            const v = r.values?.[k];
            const d = deltaFor(r, k, info.goalDir);
            const rel = d ? changeOf(d.delta, d.base) : null;
            const relText = relativeText(rel);
            return h('div', { key: k, className: 'arc-mrow', role: 'row', 'data-tone': d?.tone },
              h('span', { className: 'arc-mname', role: 'cell', title: info.text }, info.text, info.unit && h('small', null, `(${info.unit})`), info.goal && h('small', null, info.goal)),
              h('span', { className: 'arc-mval', role: 'cell' }, fmtNum(v)),
              h('span', {
                className: 'arc-delta', role: 'cell', 'data-tone': d?.tone || 'none',
                ...(relText ? { title: label('relative', { base: fmtNum(d.base), relative: relText }) } : {}),
              },
                d ? `${toneArrow[d.tone]} ${fmtSigned(d.delta)}` : '—',
                relText && h('small', { className: 'arc-rel' }, ` ${relText}`)));
          })),
        ...['hypothesis', 'observation'].filter(k => r[k]).map(k =>
          h('div', { key: k, className: 'arc-note-box' }, h('strong', null, label(k)), h('p', { className: 'arc-note' }, r[k]))),
        r.failed_constraints?.length > 0 && h('ul', { className: 'arc-warning', 'data-fail': true },
          ...r.failed_constraints.map((w, i) => h('li', { key: i }, show(w)))),
        Array.isArray(warns) && warns.length > 0 && h('ul', { className: 'arc-warning' },
          ...warns.map((w, i) => h('li', { key: i }, show(w)))),
        h('details', { className: 'arc-prov' },
          h('summary', null, label('provenance')),
          h('dl', null, ...prov.map(([k, val]) => h(React.Fragment, { key: k }, h('dt', null, k), h('dd', null, show(val)))))),
        h('div', { className: 'arc-foot' },
          button({ 'data-arc-focus': `chart:${r.record_id}`, onClick: () => onShowChart(r.record_id) }, label('chart'))));
    }

    function record(r) {
      const open = detail === r.record_id;
      const located = Boolean(returnPoint && open && r.record_id === id);
      const when = shortTime(r.evaluated_at || r.committed_at) || String(r.record_id).slice(-8);
      const hyp = firstLine(r.hypothesis) || `${label('record')} · ${String(r.record_id).slice(-8)}`;
      const nonVerified = r.trust_level && r.trust_level !== 'VERIFIED';
      return h('div', { key: r.record_id, className: 'arc-run', 'data-selected': r.record_id === selectedId, 'data-located': located },
        button({
          className: 'arc-summary', 'data-arc-focus': `record:${r.record_id}`, 'aria-expanded': open, ref: open ? focusTarget : null,
          onClick: e => { if (!open) cue(e.currentTarget.parentElement); setDetail(open ? null : r.record_id); },
        },
          h('span', { className: 'arc-arrow', 'aria-hidden': true }, open ? '▾' : '▸'),
          located && h('span', { className: 'arc-origin' }, label('located')),
          h('span', { className: 'arc-time' }, when),
          h('span', { className: 'arc-hyp-line', title: r.hypothesis || r.record_id }, hyp),
          h('span', { className: 'arc-right' },
            nonVerified && h('span', { className: 'arc-pill', 'data-tone': 'warn' }, r.trust_level),
            frontier?.has(r.record_id) && h('span', { className: 'arc-star', title: 'Pareto' }, '★'),
            r.constraints_passed === false && h('span', { className: 'arc-pill', 'data-tone': 'bad' }, `× ${label('fail')}`))),
        open ? details(r) : null);
    }

    function group(k, rows) {
      const open = openGroups.has(k), head = rows[0];
      const hash = head.commit || k.slice(0, 7);
      const summary = summaries.get(k), state = summary.state;
      const title = firstLine(head.commit_message) || firstLine(summary.hypothesis) || head.branch || label('untitled');
      const hasPareto = rows.some(r => frontier?.has(r.record_id));
      const pVal = primary ? head.values?.[primary.name] : null;
      const pDelta = primary ? deltaFor(head, primary.name, primary.goal || 'none') : null;
      const pRel = pDelta ? changeOf(pDelta.delta, pDelta.base) : null;
      const pRelText = relativeText(pRel);
      return h('div', { key: k, className: 'arc-group', 'data-tone': pDelta?.tone },
        button({
          className: 'arc-heading', 'data-arc-focus': `group:${k}`, 'aria-expanded': open,
          onClick: e => {
            if (!open) cue(e.currentTarget.parentElement);
            setGroups(prev => { const next = new Set(prev); if (next.has(k)) next.delete(k); else next.add(k); return next; });
          },
        },
          h('span', { className: 'arc-arrow', 'aria-hidden': true }, open ? '▾' : '▸'),
          h('code', { className: 'arc-hash' }, hash),
          h('span', { className: 'arc-title', title }, title),
          h('span', { className: 'arc-right' },
            typeof pVal === 'number' && h('span', { className: 'arc-val' }, fmtNum(pVal)),
            pDelta && pDelta.delta !== 0 && h('span', {
              className: 'arc-delta', 'data-tone': pDelta.tone,
              ...(pRelText ? { title: label('relative', { base: fmtNum(pDelta.base), relative: pRelText }) } : {}),
            },
              `${toneArrow[pDelta.tone]}${fmtSigned(pDelta.delta)}`,
              pRelText && h('small', { className: 'arc-rel' }, ` ${pRelText}`)),
            hasPareto && h('span', { className: 'arc-star', title: 'Pareto' }, '★'),
            state === 'fail' ? h('span', { className: 'arc-pill', 'data-tone': 'bad' }, '×')
              : skin === 'lab' && state === 'pass' ? h('span', { className: 'arc-pill', 'data-tone': 'good' }, '✓') : null,
            summary.count > 1 && h('span', { className: 'arc-count', title: label('group', { count: summary.count }) }, `×${summary.count}`))),
        open ? rows.map(record) : null);
    }

    return h('section', {
      className: 'ms-archive', 'data-archive-skin': skin, 'data-market-palette': marketPalette, ref: root,
      onFocusCapture: e => { if (e.target.dataset.arcFocus) lastFocus.current = e.target.dataset.arcFocus; },
    },
      returnPoint && button({ onClick: restore }, label('back')),
      h('div', { className: 'arc-top' },
        h('div', { className: 'arc-search' },
          h('input', { type: 'search', 'data-arc-focus': 'search', value: query, ref: searchInput, 'aria-label': label('search'), placeholder: label('hint'), onChange: e => changeQuery(e.target.value) }),
          query && button({ 'data-arc-focus': 'clear', onClick: () => { changeQuery(''); searchInput.current?.focus(); } }, label('clear'))),
        h('span', { className: 'arc-status', role: 'status' }, !index.length ? t('empty.records') : !matches.length ? label('empty') : label('range', { start: first + 1, end: first + slice.length, total: matches.length }))),
      absent && h('div', { role: 'status' }, label('missing')),
      (skin === 'lab' || skin === 'market') && groups.size > 0 && h('div', { className: 'arc-columns', 'aria-label': label(skin === 'market' ? 'tape' : 'log') },
        h('span', null, label('commit')), h('span', null, primary ? `${metricLabel(primary.name).text}${skin === 'market' ? ' · CHG%' : ''}` : label('runs'))),
      skin === 'paper' && groups.size > 0 && h('div', { className: 'arc-intro' }, label('notebook')),
      ...Array.from(groups, ([k, rows]) => group(k, rows)),
      pages > 1 && h('nav', { 'aria-label': label('pages') },
        button({ 'data-arc-focus': 'prev', disabled: current === 0, onClick: () => setPage(current - 1) }, label('prev')),
        h('span', null, label('page', { page: current + 1, pages })),
        button({ 'data-arc-focus': 'next', disabled: current + 1 === pages, onClick: () => setPage(current + 1) }, label('next'))));
  };
}
