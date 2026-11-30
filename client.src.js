import { Chart as ChartJS, registerables } from 'chart.js';
import { COMMIT_KEY, axisOptions, axisValue, buildScatter, buildSeries, formatTick, groupBySession, logApplicable, pickScatterAxes, previousPoints, shortCommit } from './src/shared/chart-math.js';
import { commitColumns, comparableDelta, cueDuration, observeChartTheme, sessionColor, trajectoryLinks } from './src/shared/chart-presentation.js';
import { createWorkspace } from './src/shared/workspace.js';
import { emptyScope, fetchSnapshot, snapshotFailure } from './src/shared/snapshot-transport.js';
import { hasMessage, translate } from './src/shared/i18n.js';

ChartJS.register(...registerables);

window.__ModuleLoader__.load({
  id: '@local/dsh-milestone',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const KIND = 'milestone';
    const ID = '@local/dsh-milestone';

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
      beforeDatasetsDraw(chart) {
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
          if (!from || !to || from.skip || to.skip) continue;
          const dx = to.x - from.x;
          const dy = to.y - from.y;
          const length = Math.hypot(dx, dy);
          if (!Number.isFinite(length) || length === 0) continue;
          const ux = dx / length;
          const uy = dy / length;
          const padFrom = Math.min(from.options.radius + 1, length / 4);
          const padTo = Math.min(to.options.radius + 1, length / 4);
          const startX = from.x + ux * padFrom;
          const startY = from.y + uy * padFrom;
          const endX = to.x - ux * padTo;
          const endY = to.y - uy * padTo;
          const head = Math.min(5, length / 4);
          const gradient = ctx.createLinearGradient(startX, startY, endX, endY);
          gradient.addColorStop(0, link.fromColor);
          gradient.addColorStop(1, link.toColor);
          ctx.strokeStyle = gradient;
          ctx.beginPath();
          ctx.moveTo(startX, startY);
          ctx.lineTo(endX, endY);
          ctx.stroke();
          const angle = Math.atan2(dy, dx);
          ctx.fillStyle = link.toColor;
          ctx.beginPath();
          ctx.moveTo(endX, endY);
          ctx.lineTo(endX - head * Math.cos(angle - 0.42), endY - head * Math.sin(angle - 0.42));
          ctx.lineTo(endX - head * Math.cos(angle + 0.42), endY - head * Math.sin(angle + 0.42));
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
        padding: '12px',
        fontSize: 12,
        color: 'var(--dsw-alias-label-primary, inherit)',
        background: 'var(--dsw-alias-bg-base, transparent)',
        overflow: 'auto',
        height: '100%',
        boxSizing: 'border-box',
      },
      header: { display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' },
      name: { fontWeight: 650, fontSize: 14 },
      meta: { color: 'var(--dsw-alias-label-secondary, inherit)', fontSize: 11 },
      row: {
        display: 'grid',
        gridTemplateColumns: '1fr auto',
        gap: 7,
        padding: '10px',
        border: '1px solid var(--ms-line, var(--dsw-alias-border-l1, rgba(127,127,127,0.25)))',
        borderRadius: 8,
        background: 'var(--ms-accent-soft, var(--dsw-alias-bg-layer-1, transparent))',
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
        fontWeight: 550,
        padding: '4px 10px',
        borderRadius: 6,
        border: '1px solid var(--ms-line-strong, var(--dsw-alias-border-l2, rgba(127,127,127,0.35)))',
        background: 'var(--ms-surface, var(--dsw-alias-bg-layer-1, transparent))',
        color: 'inherit',
        cursor: 'pointer',
      },
      chart: {
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        padding: '12px',
        border: '1px solid var(--ms-line, var(--dsw-alias-border-l1, rgba(127,127,127,0.25)))',
        borderRadius: 10,
        background: 'var(--ms-surface, var(--dsw-alias-bg-layer-1, transparent))',
        boxShadow: '0 2px 8px var(--ms-shadow, transparent)',
      },
      axisBar: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' },
      axisField: { display: 'flex', gap: 5, alignItems: 'center', minWidth: 0 },
      axisLabel: { color: 'var(--dsw-alias-label-secondary, inherit)', fontSize: 10, fontWeight: 600 },
      select: {
        fontSize: 11,
        maxWidth: 148,
        minHeight: 26,
        padding: '3px 6px',
        borderRadius: 5,
        border: '1px solid var(--ms-line-strong, var(--dsw-alias-border-l2, rgba(127,127,127,0.35)))',
        background: 'var(--ms-base, var(--dsw-alias-bg-base, transparent))',
        color: 'inherit',
      },
      chartNote: { color: 'var(--dsw-alias-label-secondary, inherit)', fontSize: 10, lineHeight: 1.5 },
      commitMessage: {
        display: '-webkit-box',
        WebkitLineClamp: 2,
        WebkitBoxOrient: 'vertical',
        overflow: 'hidden',
        overflowWrap: 'anywhere',
        lineHeight: 1.5,
      },
      commitMessageLabel: { color: 'var(--dsw-alias-label-secondary, inherit)', fontWeight: 600 },
      toggleRow: { display: 'flex', gap: 4, alignItems: 'center' },
      toggle: (isActive) => ({
        fontSize: 10,
        padding: '3px 9px',
        borderRadius: 999,
        border: '1px solid var(--ms-line, var(--dsw-alias-border-l1, rgba(127,127,127,0.35)))',
        background: isActive ? 'var(--ms-accent-soft, var(--dsw-alias-bg-layer-2, rgba(127,127,127,0.18)))' : 'transparent',
        color: isActive ? 'var(--ms-accent, inherit)' : 'inherit',
        cursor: 'pointer',
        opacity: isActive ? 1 : 0.8,
      }),
      legendRow: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', fontSize: 10, color: 'var(--dsw-alias-label-secondary, inherit)' },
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
            if (!controller.signal.aborted) setState({ key: cacheKey, sessionId, data });
          } catch (error) {
            if (!controller.signal.aborted) setState(prev => snapshotFailure(prev, cacheKey, sessionId, scope, error));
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
      if (state?.key === cacheKey) return state;
      return state?.sessionId === sessionId && state.data?.initialized
        ? { loading: true, data: emptyScope(state.data, scope) } : { loading: true };
    }

    function formatValue(value) {
      if (value === null || value === undefined) return '—';
      if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toFixed(3);
      return String(value);
    }


    const plotStyles = `
      .ms-plot{min-width:0;overflow-wrap:anywhere}.ms-plot *{box-sizing:border-box}
      .ms-plot button:hover,.ms-plot select:hover{border-color:var(--ms-accent);background:var(--ms-accent-soft)}
      .ms-plot .ms-plot-head{display:grid;gap:6px;padding:11px;min-width:0;border:1px solid var(--ms-line);border-radius:7px;background:var(--ms-tint);overflow-wrap:anywhere}
      .ms-plot .ms-plot-kicker,.ms-plot .ms-plot-margin small{font:650 10px/1.4 ui-monospace,monospace;letter-spacing:.09em;color:var(--ms-accent)}
      .ms-plot .ms-plot-kicker code{display:inline-block;border:1px solid var(--ms-line-strong);border-radius:4px;padding:1px 5px;background:var(--ms-surface);letter-spacing:0;color:var(--ms-ink)}
      .ms-plot .ms-plot-meter{display:flex;align-items:baseline;gap:9px;flex-wrap:wrap}.ms-plot .ms-plot-meter b{font-size:27px;line-height:1.05;font-weight:700;letter-spacing:-.025em;font-variant-numeric:tabular-nums}.ms-plot .ms-plot-meter span{font-size:11px;color:var(--ms-muted)}
      .ms-plot[data-plot-skin=lab]{border-radius:3px;box-shadow:none;background:linear-gradient(180deg,var(--ms-tint),var(--ms-surface) 190px)}
      .ms-plot[data-plot-skin=lab] .ms-plot-head{font-family:ui-monospace,monospace;border:0;border-inline-start:3px solid var(--ms-accent);border-radius:0;background:var(--ms-accent-soft)}
      .ms-plot .ms-plot-delta{border-top:1px dashed var(--ms-line-strong);padding-top:6px;color:var(--ms-muted);font-size:11px}
      .ms-plot[data-plot-skin=paper]{border-radius:3px;box-shadow:none}
      .ms-plot[data-plot-skin=paper] .ms-plot-head{padding:9px 4px 12px;border:0;border-bottom:3px double var(--ms-accent);border-radius:0;background:transparent}
      .ms-plot[data-plot-skin=paper] .ms-plot-meter b,.ms-plot .ms-plot-margin{font-family:ui-serif,Georgia,serif}
      .ms-plot .ms-plot-margin{margin:0;padding:8px 10px;border-inline-start:2px solid var(--ms-accent);border-radius:0 4px 4px 0;background:var(--ms-tint);font-size:14px;line-height:1.55}.ms-plot .ms-plot-margin div{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
      .ms-plot .ms-plot-readings{display:flex;flex-wrap:wrap;gap:8px 26px}
      .ms-plot .ms-scale{display:inline-flex;border:1px solid var(--ms-line);border-radius:5px;overflow:hidden}
      .ms-plot .ms-scale button{border:0;background:transparent;color:var(--ms-muted);font-size:10px;font-weight:600;padding:2px 7px;cursor:pointer}
      .ms-plot .ms-scale button[aria-pressed=true]{background:var(--ms-accent-soft);color:var(--ms-accent)}
      .ms-plot .ms-scale button:disabled{opacity:.4;cursor:default}
      .ms-plot .ms-plot-beacon{position:absolute;width:14px;height:14px;border-radius:50%;border:2px solid var(--ms-accent);opacity:0;pointer-events:none}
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
      const [xScale, setXScale] = React.useState('linear');
      const [yScale, setYScale] = React.useState('linear');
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
      const multiSession = sessionIds.length > 1;
      const xMeta = (isScatter ? yOptions : xOptions).find((option) => option.key === activeX);
      const yMeta = yOptions.find((option) => option.key === activeY);
      const byCommit = !isScatter && activeX === COMMIT_KEY;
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
      const links = trajectoryLinks(points);
      const columns = byCommit ? commitColumns(points) : null;
      const xLogOk = (isScatter || activeX !== COMMIT_KEY) && xMeta?.source !== 'time' && logApplicable(points.map(({ x }) => x));
      const yLogOk = yMeta?.source !== 'time' && logApplicable(points.map(({ y }) => y));
      const xLog = xScale === 'log' && xLogOk;
      const yLog = yScale === 'log' && yLogOk;
      const [themeRevision, setThemeRevision] = React.useState(0);
      React.useEffect(() => observeChartTheme(document, () => setThemeRevision((revision) => revision + 1)), []);

      const signature = JSON.stringify([mode, xMeta, yMeta, skin, themeRevision, t.language, branches, sessionIds, xLog, yLog,
        points.map(({ x, y, order, record }) => [x, y, order, record.record_id, record.commit, record.commit_id, record.session_id, record.branch, record.trust_level]),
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
        const colors = points.map(({ record }) => sessionColor(record.session_id));
        const datasets = [{
          data: points.map(({x, y, record}, i) => ({ x: columns ? columns.labels[columns.positions[i]] : x, y, record })),
          // The trajectory plugin draws the only path, in history order rather than X order.
          showLine: false,
          pointRadius: isScatter ? 3.6 : 3,
          pointHoverRadius: 6,
          pointHitRadius: 7,
          pointBackgroundColor: points.map(({ record }, i) => record.trust_level === 'VERIFIED' ? colors[i] : 'transparent'),
          pointBorderColor: colors,
          pointBorderWidth: points.map(({ record }) => record.trust_level === 'VERIFIED' ? 0 : 1.4),
        }];

        const clock = (ms) => {
          const at = new Date(Number(ms));
          const pad = (value) => String(value).padStart(2, '0');
          return `${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}:${pad(at.getMinutes())}`;
        };
        const linearAxis = (meta, scale, extra = {}) => ({
          type: scale ? 'logarithmic' : 'linear',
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
        const prior = previousPoints(points);
        const signed = (value) => `${value > 0 ? '+' : ''}${formatValue(value)}`;
        const chart = new ChartJS(canvas.getContext('2d'), {
          type: isScatter ? 'scatter' : 'line',
          data: { labels: columns?.labels, datasets },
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
                    const lines = [`${formatValue(item.raw?.y)} · ${record?.trust_level || 'unknown'} · Session ${record?.session_id?.slice(-8) || '—'}`];
                    if (isScatter) lines.unshift(`${axisTitle(xMeta)}: ${formatValue(item.raw?.x)}`);
                    const before = prior.get(record?.record_id);
                    if (before) {
                      const parts = [];
                      if (before.dy !== null) parts.push(`${t('chart.deltaY')} ${signed(before.dy)}`);
                      if (isScatter && before.dx !== null) parts.push(`${t('chart.deltaX')} ${signed(before.dx)}`);
                      if (parts.length === 0) return lines;
                      lines.push(`${parts.join(' · ')} ${t('chart.since')} ${shortCommit(before.point.record)}`);
                    }
                    return lines;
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
                : linearAxis(xMeta, xLog, isScatter ? { grace: '10%' } : {}),
              y: linearAxis(yMeta, yLog, { grace: '8%' }),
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
      const readingX = selectedPoint ? selectedPoint.x : current ? axisValue(current, xMeta) : null;
      const readingY = selectedPoint ? selectedPoint.y : reading;
      const delta = skin === 'lab' && current ? comparableDelta(records, current, activeY) : null;
      const hash = r => String(r?.commit || '—').slice(0,7);
      const readingBar = current && h('header', {className:'ms-plot-head'},
        h('div',{className:'ms-plot-kicker'},t(selected ? 'chart.selection' : 'chart.latest'), ' · ',h('code',{ref:hashRef},hash(current))),
        h('div',{className:'ms-plot-readings'},
          isScatter && h('div',{className:'ms-plot-meter'},h('b',null,formatValue(readingX)),h('span',null,axisTitle(xMeta))),
          h('div',{className:'ms-plot-meter'},h('b',null,formatValue(readingY)),h('span',null,axisTitle(yMeta)))),
        skin === 'lab' && h('div',{className:'ms-plot-delta'},delta ? `Δ ${delta.delta > 0 ? '+' : ''}${formatValue(delta.delta)} · ${t('chart.vs')} ${hash(delta.record)} · VERIFIED` : `Δ — · ${t('chart.noReference')}`),
        skin === 'paper' && h('blockquote',{className:'ms-plot-margin'},h('small',null,t('chart.margin')),h('div',null,current.hypothesis || t('chart.noHypothesis'))));
      const summary = selected && h('section', { 'aria-label': t('chart.selection'), style: { ...styles.row, display: 'grid', gridTemplateColumns: '1fr', gap: 5 } },
        h('strong', null, `${t('chart.selection')} · ${hash(selected)}`),
        selected.commit_message ? h('div', { style: styles.commitMessage }, h('span', { style: styles.commitMessageLabel }, `${t('chart.commitMessage')}: `), selected.commit_message)
          : h('div', { style: styles.commitMessage, role: 'status' }, h('span', { style: styles.commitMessageLabel }, `${t('chart.commitMessage')}: `), t('chart.noCommitMessage')),
        selectedPoint ? h('div', null, `${axisTitle(xMeta)}: ${xMeta.source === 'time' ? new Date(selectedPoint.x).toLocaleString(t.language) : formatValue(selectedPoint.x)} · ${axisTitle(yMeta)}: ${formatValue(selectedPoint.y)}`)
          : h('div', { role: 'status' }, t('chart.missingValues')),
        h('div', null, [selected.trust_level, selected.isolation, selected.constraints_passed === false ? t('constraint.failed') : selected.constraints_passed === true ? t('chart.constraintsPassed') : null].filter(Boolean).join(' · ')),
        hiddenByFilter && h('button', { type: 'button', style: styles.button, onClick: () => setBranchFilter(null) }, t('chart.revealBranch')),
        h('button', { type: 'button', style: styles.button, onClick: () => onDetails?.(selectedId) }, t('chart.details')));
      if (yOptions.length === 0) {
        return h('div', { style: styles.chart }, h('div', { style: styles.chartNote }, t('empty.metrics')), summary);
      }

      const optionText = (option) =>
        option.labelKey ? t(option.labelKey) : metricText(t, 'metric', option);
      const categoryName = (group) =>
        group.label || (hasMessage(t.language, `category.${group.id}`) ? t(`category.${group.id}`) : group.id);
      // Categories keep their first-appearance order; members keep the schema order.
      const groupedOptions = (list) => {
        const groups = [];
        const index = new Map();
        for (const option of list) {
          const id = option.category || 'other';
          let group = index.get(id);
          if (!group) {
            group = { id, label: option.categoryLabel || null, options: [] };
            index.set(id, group);
            groups.push(group);
          }
          group.options.push(option);
        }
        return groups;
      };
      const select = (which, value, list, onChange) => {
        const groups = groupedOptions(list);
        return h(
          'select',
          {
            'aria-label': which === 'x' ? t('chart.x') : t('chart.y'),
            style: styles.select,
            value,
            onChange: (event) => onChange(event.target.value),
          },
          groups.length > 1
            ? groups.map((group) =>
                h(
                  'optgroup',
                  { key: group.id, label: categoryName(group) },
                  group.options.map((option) =>
                    h('option', { key: option.key, value: option.key }, optionText(option)),
                  ),
                ),
              )
            : (groups[0]?.options ?? []).map((option) =>
                h('option', { key: option.key, value: option.key }, optionText(option)),
              ),
        );
      };
      const scaleSwitch = (which, value, set, applicable) =>
        h(
          'span',
          { className: 'ms-scale', role: 'group', 'aria-label': `${which === 'x' ? t('chart.x') : t('chart.y')} ${t('chart.log')}` },
          ['linear', 'log'].map((kind) =>
            h(
              'button',
              {
                key: kind,
                type: 'button',
                'aria-pressed': value === kind,
                disabled: kind === 'log' && !applicable,
                title: kind === 'log' && !applicable ? t('chart.logUnavailable') : undefined,
                onClick: () => set(kind),
              },
              t(kind === 'log' ? 'chart.log' : 'chart.lin'),
            ),
          ),
        );

      const lineXIsNumeric = isScatter || activeX !== COMMIT_KEY;
      const axisBar = h(
        'div',
        { style: styles.axisBar },
        h(
          'span',
          { style: styles.axisField },
          h('span', { style: styles.axisLabel }, t('chart.x')),
          select('x', activeX, isScatter ? yOptions : xOptions, isScatter ? setScatterX : setLineX),
          lineXIsNumeric && scaleSwitch('x', xLog ? 'log' : 'linear', setXScale, xLogOk),
        ),
        h(
          'span',
          { style: styles.axisField },
          h('span', { style: styles.axisLabel }, t('chart.y')),
          select('y', activeY, yOptions, isScatter ? setScatterY : setLineY),
          scaleSwitch('y', yLog ? 'log' : 'linear', setYScale, yLogOk),
        ),
      );

      const notes = [t('chart.points', { used: points.length, total: records.length }), t('chart.hollow')];
      if (links.length) notes.push(t('chart.trajectory'));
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
                    style: { ...styles.button, borderColor: branch === filter ? 'currentColor' : undefined },
                    onClick: () => setBranchFilter(branch === filter ? null : branch) },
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
        points.length ? h('div', {style:{overflowX:'auto', maxWidth:'100%'}},
          h('div', {style:{...styles.canvasWrap, minWidth:columns ? 70 + columns.labels.length * 16 : 0}},
            h('canvas', {ref:canvasRef, role:'img', 'aria-label':`${axisTitle(xMeta)} × ${axisTitle(yMeta)}`, style:styles.canvas}),
            h('i',{ref:markRef,className:'ms-plot-beacon','aria-hidden':true})))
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
      if (state.loading && !state.data) return h('div', { style: styles.root }, h('div', { style: styles.empty }, t('loading')));
      const error = state.error || state.failure;
      const failure = error && (error.i18nKey ? t(error.i18nKey, error.i18nParams) : error.message || String(error));
      if (state.error) {
        return h('div', { style: styles.root }, h('div', { style: styles.error }, failure));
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
      return h(Workspace, { key: sessionId, data, t, scope, setScope, failure, loading: state.loading, stale: state.stale });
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
