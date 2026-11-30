import { Chart as ChartJS, registerables } from 'chart.js';
import { COMMIT_KEY, TIME_KEY, axisOptions, buildScatter, buildSeries, formatTick, groupBySession, pickScatterAxes } from './src/shared/chart-math.js';
import { comparableDelta, cueDuration, observeChartTheme, scatterLinks } from './src/shared/chart-presentation.js';
import { createWorkspace } from './src/shared/workspace.js';
import { hasMessage, translate } from './src/shared/i18n.js';

ChartJS.register(...registerables);

window.__ModuleLoader__.load({
  id: '@local/dsh-milestone',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const KIND = 'milestone';
    const ID = '@local/dsh-milestone';

    /** Branch colours stay stable: first seen wins the first slot. */
    const BRANCH_PALETTE = ['#4c8bf5', '#e08c3b', '#3fa66a', '#b45fd0', '#c94f4f', '#3aa6b8'];
    const SESSION_PALETTE = BRANCH_PALETTE;

    let localeService;

    function activeLocale() {
      try {
        return localeService?.getLocale?.().active ?? 'en';
      } catch {
        return 'en';
      }
    }

    /** Translate through the live locale, re-rendering when it changes. */
    function useTranslator() {
      const [localeId, setLocaleId] = React.useState(activeLocale);
      React.useEffect(() => {
        if (!localeService?.subscribe) return undefined;
        const sync = () => setLocaleId(activeLocale());
        const stop = localeService.subscribe(sync);
        sync();
        return stop;
      }, []);
      const t = React.useCallback((key, params) => translate(localeId, key, params), [localeId]);
      t.language = localeId;
      return t;
    }

    /**
     * Draw the commit-order arrows over a scatter plot. Chart.js hands the
     * plugin pixel coordinates, so the arrows follow hover, resize and
     * axis-scale changes for free.
     */
    /** Schema text is the fallback; a known metric uses the shipped label. */
    function metricText(t, kind, option) {
      if (!option) return '';
      if (kind === 'metric' && option.labelKey) return t(option.labelKey);
      const key = `${kind}.${option.key}`;
      if (hasMessage(t.language, key)) return t(key);
      return kind === 'metric' ? (option.label || option.key) : option.unit || '';
    }

    const trajectoryPlugin = {
      id: 'milestoneTrajectory',
      afterDatasetsDraw(chart) {
        const links = chart.options.plugins?.milestoneTrajectory?.links;
        if (!links || links.length === 0) return;
        const points = chart.getDatasetMeta(0)?.data ?? [];
        const { ctx } = chart;
        ctx.save();
        ctx.lineWidth = 1.1;
        ctx.lineCap = 'round';
        for (const link of links) {
          const from = points[link.from];
          const to = points[link.to];
          if (!from || !to) continue;
          const dx = to.x - from.x;
          const dy = to.y - from.y;
          const length = Math.hypot(dx, dy);
          if (length < 12) continue;
          const ux = dx / length;
          const uy = dy / length;
          const startX = from.x + ux * 4;
          const startY = from.y + uy * 4;
          const endX = to.x - ux * 6;
          const endY = to.y - uy * 6;
          ctx.strokeStyle = link.color;
          ctx.beginPath();
          ctx.moveTo(startX, startY);
          ctx.lineTo(endX, endY);
          ctx.stroke();
          const angle = Math.atan2(dy, dx);
          ctx.fillStyle = link.color;
          ctx.beginPath();
          ctx.moveTo(endX, endY);
          ctx.lineTo(endX - 5 * Math.cos(angle - 0.42), endY - 5 * Math.sin(angle - 0.42));
          ctx.lineTo(endX - 5 * Math.cos(angle + 0.42), endY - 5 * Math.sin(angle + 0.42));
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      },
    };

    const styles = {
      root: {
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        padding: '10px 12px',
        fontSize: 12,
        color: 'var(--dsw-alias-label-primary, inherit)',
        overflow: 'auto',
        height: '100%',
        boxSizing: 'border-box',
      },
      header: { display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' },
      name: { fontWeight: 600, fontSize: 13 },
      meta: { opacity: 0.65, fontSize: 11 },
      row: {
        display: 'grid',
        gridTemplateColumns: '1fr auto',
        gap: 6,
        padding: '6px 8px',
        border: '1px solid var(--dsw-alias-border-l1, rgba(127,127,127,0.25))',
        borderRadius: 6,
      },
      mono: { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 11, opacity: 0.8 },
      badge: (tier) => ({
        fontSize: 10,
        padding: '1px 6px',
        borderRadius: 999,
        border: '1px solid currentColor',
        color:
          tier === 'VERIFIED'
            ? 'var(--dsw-alias-state-success-primary, #2f9e63)'
            : tier === 'ARTIFACT'
              ? 'var(--dsw-alias-brand-primary, #247bbf)'
              : 'var(--dsw-alias-state-warn-primary, #b8860b)',
      }),
      empty: { opacity: 0.7, lineHeight: 1.6 },
      error: { color: 'var(--dsw-alias-state-error-primary, #c0392b)', lineHeight: 1.6 },
      button: {
        alignSelf: 'flex-start',
        fontSize: 11,
        padding: '3px 10px',
        borderRadius: 6,
        border: '1px solid var(--dsw-alias-border-l1, rgba(127,127,127,0.35))',
        background: 'transparent',
        color: 'inherit',
        cursor: 'pointer',
      },
      chart: {
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        padding: '8px 8px 4px',
        border: '1px solid var(--dsw-alias-border-l1, rgba(127,127,127,0.25))',
        borderRadius: 6,
      },
      axisBar: { display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' },
      axisField: { display: 'flex', gap: 4, alignItems: 'center', minWidth: 0 },
      axisLabel: { opacity: 0.7, fontSize: 10 },
      select: {
        fontSize: 11,
        maxWidth: 132,
        padding: '2px 4px',
        borderRadius: 4,
        border: '1px solid var(--dsw-alias-border-l1, rgba(127,127,127,0.35))',
        background: 'var(--dsw-alias-bg-layer-1, transparent)',
        color: 'inherit',
      },
      chartNote: { opacity: 0.65, fontSize: 10 },
      toggleRow: { display: 'flex', gap: 4, alignItems: 'center' },
      toggle: (isActive) => ({
        fontSize: 10,
        padding: '2px 8px',
        borderRadius: 999,
        border: '1px solid var(--dsw-alias-border-l1, rgba(127,127,127,0.35))',
        background: isActive ? 'var(--dsw-alias-bg-layer-2, rgba(127,127,127,0.18))' : 'transparent',
        color: 'inherit',
        cursor: 'pointer',
        opacity: isActive ? 1 : 0.65,
      }),
      legendRow: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', fontSize: 10, opacity: 0.75 },
      legendChip: (color) => ({
        display: 'inline-flex',
        gap: 4,
        alignItems: 'center',
      }),
      legendDot: (color) => ({
        width: 8,
        height: 2,
        borderRadius: 1,
        background: color,
        display: 'inline-block',
      }),
      canvasWrap: { position: 'relative', height: 190, width: '100%' },
      canvas: { display: 'block', width: '100%', height: '100%' },
    };

    async function fetchSnapshot(sessionId, scope, signal) {
      const query = `sessionId=${encodeURIComponent(sessionId)}${scope === 'repo' ? '&scope=repo' : ''}`;
      const response = await fetch(`api/milestone/snapshot?${query}`, {
        headers: { accept: 'application/json' },
        credentials: 'same-origin',
        signal,
      });
      const fail = (key, params) => Object.assign(new Error(key), { i18nKey: key, i18nParams: params });
      if (response.status === 401 || response.status === 403) throw fail('error.ownerOnly');
      if (!response.headers.get('content-type')?.includes('application/json')) {
        throw fail('error.http', { status: response.status });
      }
      const data = await response.json();
      if (!response.ok && (response.status >= 500 || !data?.error)) throw fail('error.request', { status: response.status });
      return data;
    }

    function useSnapshot(sessionId, scope) {
      const [state, setState] = React.useState(null);
      const cacheKey = `${sessionId}#${scope}`;
      React.useEffect(() => {
        if (!sessionId) return undefined;
        const controller = new AbortController();
        let timer;
        async function refresh() {
          try {
            const data = await fetchSnapshot(sessionId, scope, controller.signal);
            if (!controller.signal.aborted) setState({ key: cacheKey, data });
          } catch (error) {
            if (!controller.signal.aborted) setState(prev => prev?.key === cacheKey && prev.data?.initialized && error.i18nKey !== 'error.ownerOnly'
              ? { ...prev, stale: true } : { key: cacheKey, error });
          } finally {
            if (!controller.signal.aborted) timer = setTimeout(refresh, 15000);
          }
        }
        void refresh();
        return () => {
          controller.abort();
          clearTimeout(timer);
        };
      }, [sessionId, scope]);
      if (!sessionId) return { error: { i18nKey: 'error.session' } };
      return state?.key === cacheKey ? state : { loading: true };
    }

    function formatValue(value) {
      if (value === null || value === undefined) return '—';
      if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toFixed(3);
      return String(value);
    }


    const plotStyles = `
      .ms-plot .ms-plot-head {display:grid;gap:4px;padding:8px 2px;min-width:0;overflow-wrap:anywhere}
      .ms-plot .ms-plot-kicker,.ms-plot .ms-plot-margin small {font:600 10px/1.4 ui-monospace,monospace;letter-spacing:.08em;color:var(--dsw-alias-label-secondary)}
      .ms-plot .ms-plot-kicker code {display:inline-block;border:1px solid var(--dsw-alias-border-l2);border-radius:3px;padding:1px 4px;letter-spacing:0;color:var(--dsw-alias-label-primary)}
      .ms-plot .ms-plot-meter {display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}.ms-plot .ms-plot-meter b {font-size:22px;line-height:1.05;font-variant-numeric:tabular-nums}.ms-plot .ms-plot-meter span{font-size:11px}
      .ms-plot[data-plot-skin=lab] .ms-plot-head {font-family:ui-monospace,monospace;border-inline-start:3px solid var(--dsw-alias-brand-primary);padding:8px;background:var(--dsw-alias-bg-layer-2)}
      .ms-plot .ms-plot-delta {border-top:1px dashed var(--dsw-alias-border-l2);padding-top:4px;font-size:11px}
      .ms-plot[data-plot-skin=paper] .ms-plot-meter b,.ms-plot .ms-plot-margin {font-family:ui-serif,Georgia,serif}
      .ms-plot .ms-plot-margin {margin:4px 0 0;padding:4px 9px;border-inline-start:2px solid var(--dsw-alias-state-warn-primary);font-size:14px;line-height:1.5}.ms-plot .ms-plot-margin div {display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
      .ms-plot .ms-plot-beacon {position:absolute;width:14px;height:14px;border-radius:50%;border:2px solid var(--dsw-alias-label-primary);opacity:0;pointer-events:none}
    `;
    function Chart({ data, t, mode, selectedId, onSelect, onDetails, skin, motion = 'off', cue = 0 }) {
      const options = axisOptions(data);
      const xOptions = options.x;
      const yOptions = options.y;
      const objectives = data.objectives || [];

      const [branchFilter, setBranchFilter] = React.useState(null);
      const onSelectRef = React.useRef(onSelect);
      React.useEffect(() => { onSelectRef.current = onSelect; }, [onSelect]);
      const [lineX, setLineX] = React.useState(COMMIT_KEY);
      const [lineY, setLineY] = React.useState(yOptions[0]?.key ?? '');
      const scatterDefaults = pickScatterAxes(data.records || [], objectives, yOptions);
      const [scatterX, setScatterX] = React.useState(scatterDefaults.x);
      const [scatterY, setScatterY] = React.useState(scatterDefaults.y);
      const canvasRef = React.useRef(null);

      const isScatter = mode === 'scatter';
      const activeX = isScatter
        ? (yOptions.some((option) => option.key === scatterX) ? scatterX : (yOptions[0]?.key ?? ''))
        : (xOptions.some((option) => option.key === lineX) ? lineX : COMMIT_KEY);
      const activeY = isScatter
        ? (yOptions.some((option) => option.key === scatterY) ? scatterY : (yOptions[1]?.key ?? yOptions[0]?.key ?? ''))
        : (yOptions.some((option) => option.key === lineY) ? lineY : (yOptions[0]?.key ?? ''));
      const records = data.records || [];
      const sessionIds = [...new Set(records.map((record) => record.session_id || ''))];
      const multiSession = !isScatter && sessionIds.length > 1;
      const commitFallback = !isScatter && multiSession && activeX === COMMIT_KEY;
      const effectiveX = commitFallback ? TIME_KEY : activeX;
      const xMeta = (isScatter ? yOptions : xOptions).find((option) => option.key === effectiveX);
      const yMeta = yOptions.find((option) => option.key === activeY);
      const byCommit = !isScatter && effectiveX === COMMIT_KEY;
      const branches = [...new Set(records.map((record) => record.branch || ''))];
      const filter = branches.includes(branchFilter) ? branchFilter : null;
      const allPoints = yMeta
        ? (isScatter ? buildScatter(records, xMeta, yMeta) : buildSeries(records, xMeta, yMeta))
        : [];
      const points = filter === null ? allPoints : allPoints.filter(({ record }) => (record.branch || '') === filter);
      const selected = records.find((record) => record.record_id === selectedId);
      const selectedPoint = selected && allPoints.find(({ record }) => record.record_id === selectedId);
      const hiddenByFilter = selected && filter !== null && (selected.branch || '') !== filter;
      const sessionGroups = multiSession ? groupBySession(points) : [];
      const sessionColor = (id) =>
        SESSION_PALETTE[Math.max(0, sessionIds.indexOf(id)) % SESSION_PALETTE.length];

      const branchColor = (branch) => BRANCH_PALETTE[Math.max(0, branches.indexOf(branch)) % BRANCH_PALETTE.length];
      const links = isScatter ? scatterLinks(points, branchColor) : [];
      const [themeRevision, setThemeRevision] = React.useState(0);
      React.useEffect(() => observeChartTheme(document, () => setThemeRevision((revision) => revision + 1)), []);

      const signature = JSON.stringify([mode, xMeta, yMeta, skin, themeRevision, t.language, branches, sessionIds,
        points.map(({ x, y, record }) => [x, y, record.record_id, record.commit, record.session_id, record.branch, record.trust_level]),
      ]);
      const chartRef = React.useRef(null);
      const pointRef = React.useRef(null);
      const markRef = React.useRef(null);
      const hashRef = React.useRef(null);
      const previousCue = React.useRef(cue);

      const axisTitle = (meta) => {
        if (!meta) return '';
        const label = metricText(t, 'metric', meta);
        const unit = metricText(t, 'unit', meta);
        return unit ? `${label} (${unit})` : label;
      };

      React.useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas || points.length === 0) return undefined;
        const computed = window.getComputedStyle(canvas);
        const token = (name, fallback) => computed.getPropertyValue(name).trim() || fallback;
        const labelColor = token('--dsw-alias-label-primary', '#8a8f98');
        const gridColor = token(skin === 'lab' ? '--dsw-alias-border-l2' : '--dsw-alias-border-l1', 'rgba(127,127,127,0.25)');
        const brandColor = token('--dsw-alias-brand-primary', '#247bbf');
        const warnColor = token('--dsw-alias-state-warn-primary', '#b8860b');

        const makeDataset = (groupPoints, color) => {
          const verified = groupPoints.map((point) => point.record.trust_level === 'VERIFIED');
          return {
            data: groupPoints.map((point) => ({ x: point.x, y: point.y, record: point.record })),
            borderColor: color,
            borderWidth: isScatter ? 0 : 1.6,
            showLine: !isScatter,
            tension: 0.2,
            pointRadius: isScatter ? 3.6 : 3,
            pointHoverRadius: 6,
            pointHitRadius: 7,
            pointBackgroundColor: verified.map((ok, i) => ok ? (isScatter ? branchColor(groupPoints[i].record.branch || '') : color) : 'transparent'),
            pointBorderColor: verified.map((ok) => (ok ? color : warnColor)),
            pointBorderWidth: verified.map((ok) => (ok ? 0 : 1.4)),
            labels: groupPoints.map((point) => point.x),
          };
        };
        const datasets = multiSession
          ? sessionGroups.map((group) => makeDataset(group.points, sessionColor(group.sessionId)))
          : [makeDataset(points, brandColor)];

        const clock = (ms) => {
          const at = new Date(Number(ms));
          const pad = (value) => String(value).padStart(2, '0');
          return `${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}:${pad(at.getMinutes())}`;
        };
        const linearAxis = (meta, extra = {}) => ({
          type: 'linear',
          ...extra,
          title: { display: true, text: axisTitle(meta), color: labelColor, font: { size: 10 } },
          ticks: {
            color: labelColor,
            font: { size: 9 },
            maxTicksLimit: 6,
            callback: (value) => (meta?.source === 'time' ? clock(value) : formatTick(Number(value))),
          },
          grid: { color: gridColor, lineWidth: skin === 'lab' ? 1.4 : skin === 'paper' ? 0.45 : 0.8, tickColor: 'transparent' },
          border: { color: gridColor },
        });

        pointRef.current = null;
        const chart = new ChartJS(canvas.getContext('2d'), {
          type: isScatter ? 'scatter' : 'line',
          data: { datasets },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            interaction: { mode: 'nearest', intersect: true },
            font: { family: skin === 'lab' ? 'ui-monospace, monospace' : computed.fontFamily },
            onClick: (_event, hits, instance) => {
              const hit = hits[0];
              if (hit) onSelectRef.current?.(instance.data.datasets[hit.datasetIndex].data[hit.index].record.record_id);
            },
            plugins: {
              legend: { display: false },
              milestoneTrajectory: { links },
              tooltip: {
                callbacks: {
                  title: (items) => {
                    const record = items[0]?.raw?.record;
                    return `${String(record?.commit || '').slice(0, 12)}${record?.branch ? ` · ${record.branch}` : ''}`;
                  },
                  label: (item) => {
                    const record = item.raw?.record;
                    return `${formatValue(item.raw?.y)} · ${record?.trust_level || 'unknown'}`;
                  },
                },
              },
            },
            scales: {
              x: byCommit
                ? {
                    type: 'category',
                    title: { display: true, text: t('chart.axis.commitTitle'), color: labelColor, font: { size: 10 } },
                    ticks: {
                      color: labelColor,
                      font: { size: 9, family: 'ui-monospace, Menlo, monospace' },
                      maxTicksLimit: 8,
                      maxRotation: 0,
                      autoSkip: true,
                    },
                    grid: { color: gridColor, lineWidth: skin === 'lab' ? 1.4 : skin === 'paper' ? 0.45 : 0.8, tickColor: 'transparent' },
                    border: { color: gridColor },
                  }
                : linearAxis(xMeta, isScatter ? { grace: '10%' } : {}),
              y: linearAxis(yMeta, { grace: '8%' }),
            },
          },
          plugins: [trajectoryPlugin, {
            id: 'milestoneReticle',
            afterDatasetsDraw(instance) {
              const hit = pointRef.current;
              const p = hit && instance.getDatasetMeta(hit.ds).data[hit.index];
              if (!p || p.skip || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
              if (markRef.current) { markRef.current.style.left = `${p.x}px`; markRef.current.style.top = `${p.y}px`; }
              if (skin !== 'lab') return;
              const {ctx, chartArea:{left,right,top,bottom}} = instance;
              ctx.save(); ctx.strokeStyle = labelColor; ctx.globalAlpha = .8; ctx.setLineDash([4,3]);
              ctx.beginPath(); ctx.moveTo(left,p.y); ctx.lineTo(right,p.y); ctx.moveTo(p.x,top); ctx.lineTo(p.x,bottom); ctx.stroke(); ctx.restore();
            },
          }],
        });
        chartRef.current = chart;
        return () => { chart.destroy(); chartRef.current = null; };
        // The signature covers every value the chart draws; helpers rebuilt on
        // each render must not become dependencies by identity.
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [signature]);

      React.useEffect(() => {
        const chart = chartRef.current;
        if (!chart) return;
        pointRef.current = null;
        for (const [ds, dataset] of chart.data.datasets.entries()) {
          const index = dataset.data.findIndex(({record}) => record.record_id === selectedId);
          if (index >= 0) pointRef.current = {ds, index};
          dataset.pointRadius = dataset.data.map(({ record }) => record.record_id === selectedId ? 7 : (isScatter ? 3.6 : 3));
          dataset.pointStyle = dataset.data.map(({ record }) => record.record_id === selectedId ? 'rectRot' : 'circle');
        }
        chart.update('none');
      }, [signature, selectedId]);

      const stopCue = React.useRef(null);
      React.useLayoutEffect(() => () => stopCue.current?.(), [motion, cue, selectedId, signature]);
      React.useEffect(() => {
        const media = window.matchMedia?.('(prefers-reduced-motion: reduce)');
        const duration = cueDuration(previousCue.current, cue, motion, media?.matches);
        previousCue.current = cue;
        if (!duration || !selectedId) return;
        const vivid = motion === 'vivid';
        const animations = [hashRef.current?.animate?.([
          { outline: '2px solid currentColor', transform: vivid ? 'translateY(-3px)' : 'none' },
          { outline: '0 solid transparent', transform: 'none' },
        ], {duration, easing:'ease-out'})];
        if (pointRef.current && chartRef.current) animations.push(markRef.current?.animate?.([
          {opacity:1, transform:'translate(-50%,-50%) scale(.8)'},
          {opacity:0, transform:`translate(-50%,-50%) scale(${vivid ? 2.8 : 1.7})`},
        ], {duration, easing:'ease-out'}));
        const stop = () => animations.forEach(a => a?.cancel());
        const changed = () => { if (media.matches) stop(); };
        stopCue.current = stop;
        media?.addEventListener('change', changed);
        return () => { stop(); stopCue.current = null; media?.removeEventListener('change', changed); };
      }, [motion, cue, selectedId, signature]);

      const current = selected || records.reduce((last, r) => {
        if ((filter !== null && (r.branch || '') !== filter) || !Number.isFinite(r.values?.[activeY])) return last;
        const stamp = v => Date.parse(v?.evaluated_at) || Date.parse(v?.committed_at) || 0;
        return !last || stamp(r) >= stamp(last) ? r : last;
      }, null);
      const reading = current?.values?.[activeY];
      const delta = skin === 'lab' && current ? comparableDelta(records, current, activeY) : null;
      const hash = r => String(r?.commit || '—').slice(0,7);
      const readingBar = current && h('header', {className:'ms-plot-head'},
        h('div',{className:'ms-plot-kicker'},t(selected ? 'chart.selection' : 'chart.latest'), ' · ',h('code',{ref:hashRef},hash(current))),
        h('div',{className:'ms-plot-meter'},h('b',null,formatValue(reading)),h('span',null,axisTitle(yMeta))),
        skin === 'lab' && h('div',{className:'ms-plot-delta'},delta ? `Δ ${delta.delta > 0 ? '+' : ''}${formatValue(delta.delta)} · ${t('chart.vs')} ${hash(delta.record)} · VERIFIED` : `Δ — · ${t('chart.noReference')}`),
        skin === 'paper' && h('blockquote',{className:'ms-plot-margin'},h('small',null,t('chart.margin')),h('div',null,current.hypothesis || t('chart.noHypothesis'))));
      const summary = selected && h('section', { 'aria-label': t('chart.selection'), style: { ...styles.row, display: 'grid', gridTemplateColumns: '1fr', gap: 5 } },
        h('strong', null, `${t('chart.selection')} · ${hash(selected)}`),
        selectedPoint ? h('div', null, `${axisTitle(xMeta)}: ${xMeta.source === 'time' ? new Date(selectedPoint.x).toLocaleString(t.language) : formatValue(selectedPoint.x)} · ${axisTitle(yMeta)}: ${formatValue(selectedPoint.y)}`)
          : h('div', { role: 'status' }, t('chart.missingValues')),
        h('div', null, [selected.trust_level, selected.isolation, selected.constraints_passed === false ? t('constraint.failed') : selected.constraints_passed === true ? t('chart.constraintsPassed') : null].filter(Boolean).join(' · ')),
        hiddenByFilter && h('button', { type: 'button', style: styles.button, onClick: () => setBranchFilter(null) }, t('chart.revealBranch')),
        h('button', { type: 'button', style: styles.button, onClick: () => onDetails?.(selectedId) }, t('chart.details')));
      if (yOptions.length === 0) {
        return h('div', { style: styles.chart }, h('div', { style: styles.chartNote }, t('empty.metrics')), summary);
      }

      const select = (which, value, list, onChange) =>
        h(
          'select',
          {
            'aria-label': which === 'x' ? t('chart.x') : t('chart.y'),
            style: styles.select,
            value,
            onChange: (event) => onChange(event.target.value),
          },
          list.map((option) =>
            h(
              'option',
              { key: option.key, value: option.key },
              option.labelKey ? t(option.labelKey) : metricText(t, 'metric', option),
            ),
          ),
        );

      const axisBar = h(
        'div',
        { style: styles.axisBar },
        h(
          'span',
          { style: styles.axisField },
          h('span', { style: styles.axisLabel }, t('chart.x')),
          select('x', activeX, isScatter ? yOptions : xOptions, isScatter ? setScatterX : setLineX),
        ),
        h(
          'span',
          { style: styles.axisField },
          h('span', { style: styles.axisLabel }, t('chart.y')),
          select('y', activeY, yOptions, isScatter ? setScatterY : setLineY),
        ),
      );

      const notes = [t('chart.points', { used: points.length, total: records.length }), t('chart.hollow')];
      if (links.length) notes.push(t('chart.trajectory'));
      if (commitFallback) notes.push(t('chart.noCommitAxis'));
      if (multiSession) notes.push(t('scope.sessions', { count: sessionIds.length }));
      const sessionLegend = multiSession
        ? h(
            'div',
            { style: styles.legendRow },
            ...sessionGroups.map((group) =>
              h(
                'span',
                { key: group.sessionId || 'none', style: styles.legendChip(sessionColor(group.sessionId)) },
                h('span', { style: styles.legendDot(sessionColor(group.sessionId)) }),
                `${String(group.sessionId || '—').slice(-8)} · ${group.points.length}`,
              ),
            ),
          )
        : null;
      const legend =
        branches.length > 1 || filter !== null
          ? h(
              'div',
              { style: styles.legendRow },
              h('span', null, t('chart.branchLegend')),
              ...branches.map((branch) =>
                h(
                  'button',
                  { key: branch, type: 'button', 'aria-pressed': branch === filter,
                    style: { ...styles.button, ...styles.legendChip(branchColor(branch)), borderColor: branch === filter ? 'currentColor' : undefined },
                    onClick: () => setBranchFilter(branch === filter ? null : branch) },
                  isScatter && h('span', { style: styles.legendDot(branchColor(branch)) }),
                  `${branch === filter ? '✓ ' : ''}${branch || '—'}`,
                ),
              ),
            )
          : null;

      return h(
        'div',
        { style: styles.chart, className:'ms-plot', 'data-plot-skin':skin },
        h('style',null,plotStyles), readingBar,
        axisBar,
        legend,
        points.length ? h('div', { style: styles.canvasWrap }, h('canvas', { ref: canvasRef, role: 'img', 'aria-label': `${axisTitle(xMeta)} × ${axisTitle(yMeta)}`, style: styles.canvas }), h('i',{ref:markRef,className:'ms-plot-beacon','aria-hidden':true}))
          : h('div', { style: styles.chartNote }, t('empty.points')),
        sessionLegend,
        h('div', { style: styles.chartNote }, notes.join(' · ')),
        points.length > 0 && h('label', { style: styles.axisField }, t('chart.choosePoint'),
          h('select', { style: styles.select, value: selectedPoint && !hiddenByFilter ? selectedId : '', onChange: (event) => onSelect?.(event.target.value) },
            h('option', { value: '', disabled: true }, t('chart.choosePoint')),
            points.map(({ record, y }, i) => h('option', { key: record.record_id, value: record.record_id }, `${i + 1}. ${String(record.commit || '—').slice(0, 7)} · ${formatValue(y)}`)))),
        summary,
      );
    }

    const Workspace = createWorkspace(React, Chart);

    const errorKeyFor = (code) =>
      ({
        NOT_GIT_REPO: 'error.notGitRepo',
        SESSION_UNAVAILABLE: 'error.sessionGone',
      })[code] || null;

    function Panel(props) {
      const sessionId = props.sessionId;
      const t = useTranslator();
      const [scope, setScope] = React.useState('repo');
      const state = useSnapshot(sessionId, scope);
      if (state.loading) return h('div', { style: styles.root }, h('div', { style: styles.empty }, t('loading')));
      if (state.error) {
        const message = state.error.i18nKey
          ? t(state.error.i18nKey, state.error.i18nParams)
          : state.error.message || String(state.error);
        return h('div', { style: styles.root }, h('div', { style: styles.error }, message));
      }
      const data = state.data || {};
      if (data.error) {
        const key = errorKeyFor(data.error.code);
        const message = key
          ? t(key)
          : t('error.code', { code: data.error.code, message: data.error.message || '' });
        return h('div', { style: styles.root }, h('div', { style: styles.error }, message));
      }
      if (!data.initialized) {
        return h(
          'div',
          { style: styles.root },
          h('div', { style: styles.name }, 'Milestone'),
          h('div', { style: styles.empty }, t('empty.schema')),
        );
      }
      return h(Workspace, { key: `${sessionId}:${scope}`, data, t, scope, setScope, stale: state.stale });
    }

    function Title() {
      return h('span', null, 'Milestone');
    }

    function OpenButton() {
      const [available, setAvailable] = React.useState(false);
      React.useEffect(() => setAvailable(true), []);
      return h(
        'button',
        {
          type: 'button',
          style: styles.button,
          disabled: !available,
          onClick: () => openPanel(),
        },
        'Milestone',
      );
    }

    let openPanel = () => {};

    return {
      inject: ['slots', 'sidebarRightTabs', 'sidebarRight', 'locale'],
      apply(ctx) {
        localeService = ctx.locale ?? null;
        openPanel = () => {
          try {
            ctx.sidebarRight.openTab(KIND);
          } catch (error) {
            console.error('milestone: could not open panel', error);
          }
        };

        ctx.effect(() =>
          ctx.sidebarRightTabs.register({
            id: ID,
            kind: KIND,
            multiple: false,
            priority: 'extension',
            title: () => 'Milestone',
            guide: [
              {
                id: 'milestone-panel',
                order: 20,
                title: () => 'Milestone',
                description: () => 'Version metrics, trust tiers and the Pareto frontier',
              },
            ],
          }),
        );

        ctx.effect(() =>
          ctx.slots.register({ name: 'sidebar.right.pane.tab', key: ID }, Panel),
        );
        ctx.effect(() =>
          ctx.slots.register({ name: 'sidebar.right.pane.tab.title', key: ID }, Title),
        );
        ctx.effect(() =>
          ctx.slots.inject('conversation.composer.dock', () =>
            ctx.slots.register({ name: 'conversation.composer.dock', id: 'milestone-open', order: 30 }, OpenButton),
          ),
        );
      },
    };
  },
});
