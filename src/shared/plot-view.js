import { COMMIT_KEY, axisOptions, axisValue, buildScatter, buildSeries, formatTick, groupBySession, logApplicable, pickScatterAxes, previousPoints, shortCommit } from './chart-math.js';
import { bestSoFar, branchColor, branchEdges, buildCandles, buildVolumes, changeOf, commitColumns, comparableDelta, cueDuration, deltaTone, eligibleRecord, formatFactor, formatPercent, frontier2d, idealCorner, metricEpochs, movingAverage, observeChartTheme, relativeText, sessionSwatch, topoOrder, trajectoryLinks } from './chart-presentation.js';
import { buildAnimScene } from './anim-scene.js';
import { createAnimPlayer } from './anim-player.js';
import { overlayPlugin, withAlpha } from './plot-draw.js';
import { plotCss } from './plot-style.js';
import { commitViewport, viewportGestures } from './plot-viewport.js';
import { hasMessage } from './i18n.js';

/** Schema text is the fallback; a known metric uses the shipped label. */
export function metricText(t, kind, option) {
  if (!option) return '';
  if (kind === 'metric' && option.labelKey) return t(option.labelKey);
  const key = `${kind}.${option.key}`;
  if (hasMessage(t.language, key)) return t(key);
  return kind === 'metric' ? (option.label || option.key) : option.unit || '';
}

export function formatValue(value) {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'number') {
    if (Number.isInteger(value)) return String(value);
    const abs = Math.abs(value);
    return value.toFixed(abs >= 100 ? 1 : abs >= 1 ? 2 : 3);
  }
  return String(value);
}

const signed = (value) => `${value > 0 ? '+' : value < 0 ? '−' : '±'}${formatValue(Math.abs(value))}`;
const toneArrow = { good: '▲', bad: '▼', flat: '■', neutral: '◆', none: '' };
const firstLine = (text) => String(text || '').split('\n')[0].trim();
const hash = (r) => String(r?.commit || r?.commit_id || '—').slice(0, 7);

/** Palette per reading style, read from the CSS custom properties of `.ms-plot`. */
function palette(el) {
  const css = window.getComputedStyle(el);
  const v = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
  return {
    ink: v('--plot-ink', '#666'), muted: v('--plot-muted', '#888'), grid: v('--plot-grid', 'rgba(127,127,127,.2)'),
    trace: v('--plot-trace', '#888'), point: v('--plot-point', '#888'), accent: v('--plot-accent', '#4176e6'),
    accent2: v('--plot-accent2', '#4176e6'), cursor: v('--plot-cursor', '#4176e6'), highlight: v('--plot-highlight', '#ffe14d'),
    good: v('--plot-good', '#2f9e63'), bad: v('--plot-bad', '#c0392b'), surface: v('--plot-surface', '#fff'),
    base: v('--ms-base', v('--dsw-alias-bg-base', '#fff')),
    screen: v('--plot-screen', '#000'), tipBg: v('--plot-tip-bg', 'rgba(20,20,24,.92)'), tipInk: v('--plot-tip-ink', '#fff'),
    glow: Number(v('--plot-glow', '0')) || 0,
    font: css.fontFamily, mono: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    hand: v('--plot-hand', 'cursive'),
  };
}

export function createPlot(React, ChartJS) {
  const h = React.createElement;
  const AnimPlayer = createAnimPlayer(React);

  return function Chart({ data, t, mode, selectedId, onSelect, onDetails, skin, motion = 'off', cue = 0, marketPalette = 'intl', setMarketPalette }) {
    const options = axisOptions(data);
    const xOptions = options.x;
    const yOptions = options.y;
    const objectives = data.objectives || [];
    const frontierAll = React.useMemo(() => new Set(data.frontier || []), [data.frontier]);

    const [branchFilter, setBranchFilter] = React.useState(null);
    const onSelectRef = React.useRef(onSelect);
    React.useEffect(() => { onSelectRef.current = onSelect; }, [onSelect]);
    const primaryKey = objectives[0]?.metric && yOptions.some((o) => o.key === objectives[0].metric) ? objectives[0].metric : (yOptions[0]?.key ?? '');
    const [lineX, setLineX] = React.useState(COMMIT_KEY);
    const [lineY, setLineY] = React.useState(primaryKey);
    const scatterDefaults = pickScatterAxes(data.records || [], objectives, yOptions);
    const [scatterX, setScatterX] = React.useState(scatterDefaults.x);
    const [scatterY, setScatterY] = React.useState(scatterDefaults.y);
    const [xScale, setXScale] = React.useState('linear');
    const [yScale, setYScale] = React.useState('linear');
    const [showPath, setShowPath] = React.useState(false);
    const [showBest, setShowBest] = React.useState(true);
    const [showFrontier, setShowFrontier] = React.useState(true);
    const [showVolume, setShowVolume] = React.useState(false);
    const [showMa, setShowMa] = React.useState(false);
    const [bySession, setBySession] = React.useState(false);
    const [zoomed, setZoomed] = React.useState(false);
    const [replaying, setReplaying] = React.useState(false);
    const resetZoomRef = React.useRef(null);
    const canvasRef = React.useRef(null);
    const plotRef = React.useRef(null);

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
    const colorSessions = bySession && multiSession;
    const xMeta = (isScatter ? yOptions : xOptions).find((option) => option.key === activeX);
    const yMeta = yOptions.find((option) => option.key === activeY);
    const byCommit = !isScatter && activeX === COMMIT_KEY;
    const historyX = byCommit || (!isScatter && xMeta?.source === 'time');
    const branches = [...new Set(records.map((record) => record.branch || ''))];
    const filter = branches.includes(branchFilter) ? branchFilter : null;
    const allPoints = yMeta
      ? (isScatter ? buildScatter(records, xMeta, yMeta) : buildSeries(records, xMeta, yMeta))
      : [];
    const visible = filter === null ? allPoints : allPoints.filter(({ record }) => (record.branch || '') === filter);
    // The commit axis is a DAG, so a parent is placed before its children even
    // when the branch was written later than a sibling.
    const points = byCommit ? topoOrder(visible) : visible;
    const edges = byCommit ? branchEdges(points).map((edge) => ({ ...edge, color: branchColor(edge.branch) })) : [];
    const selected = records.find((record) => record.record_id === selectedId);
    const selectedPoint = selected && allPoints.find(({ record }) => record.record_id === selectedId);
    const hiddenByFilter = selected && filter !== null && (selected.branch || '') !== filter;
    const sessionGroups = colorSessions ? groupBySession(points) : [];
    const links = trajectoryLinks(points);
    const history = links.length ? [links[0].from, ...links.map((link) => link.to)] : points.map((_, i) => i);
    const latestIndex = history.length ? history[history.length - 1] : -1;
    const columns = byCommit ? commitColumns(points) : null;
    // Segment the series by metric definition: values measured under two
    // different extractors are not one comparable trend.
    const epochState = yMeta
      ? metricEpochs(points, data.metric_epochs, yMeta.key, { derived: yMeta.kind === 'derived', rawDeps: yMeta.rawDeps })
      : null;
    const epochX = isScatter && xMeta?.source === 'value'
      ? metricEpochs(points, data.metric_epochs, xMeta.key, { derived: xMeta.kind === 'derived', rawDeps: xMeta.rawDeps })
      : null;
    const staleMask = points.map((_, i) => Boolean(epochState?.stale[i] || epochX?.stale[i]));
    const selectedIndex = selectedPoint ? points.indexOf(selectedPoint) : -1;
    const selectedEpochStale = selectedIndex >= 0 && staleMask[selectedIndex];
    const xLogOk = (isScatter || activeX !== COMMIT_KEY) && xMeta?.source !== 'time' && logApplicable(points.map(({ x }) => x));
    const yLogOk = yMeta?.source !== 'time' && logApplicable(points.map(({ y }) => y));
    const xLog = xScale === 'log' && xLogOk;
    const yLog = yScale === 'log' && yLogOk;
    const goalX = isScatter ? xMeta?.goal : 'none';
    const goalY = yMeta?.goal || 'none';
    const best = bestSoFar(points, goalY, staleMask);
    const frontier = isScatter ? frontier2d(points, goalX, goalY, staleMask) : [];
    const corner = isScatter ? idealCorner(goalX, goalY) : null;
    const pathOrder = isScatter ? history : points.map((_, i) => i);
    const tail = history.slice(-5);
    const isMarketLine = skin === 'market' && !isScatter;
    const candles = isMarketLine ? buildCandles(points, { edges, byCommit, goal: goalY, epochBreaks: epochState?.boundaries, staleMask }) : [];
    const volumes = isMarketLine && showVolume ? buildVolumes(points, candles) : [];
    const ma = isMarketLine && showMa ? movingAverage(points, 5, staleMask) : [];
    const [themeRevision, setThemeRevision] = React.useState(0);
    React.useEffect(() => observeChartTheme(document, () => setThemeRevision((revision) => revision + 1)), []);

    const axisTitle = (meta) => {
      if (!meta) return '';
      const text = metricText(t, 'metric', meta);
      const unit = metricText(t, 'unit', meta);
      return unit ? `${text} (${unit})` : text;
    };
    const unitOf = (meta) => (meta ? metricText(t, 'unit', meta) : '');
    const goalGlyph = (goal) => goal === 'minimize' ? t('plot.lower') : goal === 'maximize' ? t('plot.higher') : '';

    const signature = JSON.stringify([mode, xMeta, yMeta, skin, marketPalette, themeRevision, t.language, branches, sessionIds, xLog, yLog, showPath, showBest, showVolume, showMa, colorSessions, showFrontier,
      points.map(({ x, y, order, record }) => [x, y, order, record.record_id, record.commit, record.commit_id, record.session_id, record.branch, record.trust_level, record.constraints_passed, record.baseline_id]),
      epochState?.keys,
      epochX?.keys,
      edges.map((edge) => [edge.from, edge.to, edge.branch]),
    ]);
    const chartRef = React.useRef(null);
    const markRef = React.useRef(null);
    const hashRef = React.useRef(null);
    const panSuppressionRef = React.useRef(0);
    const previousCue = React.useRef(cue);

    const showReplay = replaying && points.length >= 2;
    React.useEffect(() => {
      const canvas = canvasRef.current;
      if (showReplay || !canvas || points.length === 0) return undefined;
      const pal = palette(plotRef.current || canvas);
      const font = skin === 'lab' || skin === 'market' ? pal.mono : skin === 'paper' ? pal.hand : pal.font;
      const frontierSet = new Set(frontier);
      const n = history.length;
      const age = new Map(history.map((index, rank) => [index, n > 1 ? rank / (n - 1) : 1]));
      const kind = points.map(({ record }, i) => {
        if (record.constraints_passed === false) return 'fail';
        if (!eligibleRecord(record) && record.trust_level !== 'VERIFIED' && record.trust_level !== 'ARTIFACT') return 'tainted';
        if (i === best.best || frontierSet.has(i)) return 'best';
        return 'plain';
      });
      // Oscilloscope XY mode: older samples fade like phosphor persistence.
      const fade = (i) => (skin === 'lab' ? 0.3 + 0.7 * (age.get(i) ?? 1) : 1);
      const baseColor = (i) => colorSessions ? sessionSwatch(points[i].record.session_id)
        : kind[i] === 'fail' ? pal.bad : kind[i] === 'best' ? (skin === 'native' ? pal.accent : pal.accent2) : pal.point;
      // A superseded definition is tinted down, never recoloured into the
      // current segment's identity.
      const staleEpoch = staleMask;
      const stroke = points.map((_, i) => {
        const alpha = fade(i) * (staleEpoch[i] ? 0.45 : 1) * (kind[i] === 'plain' && isScatter && skin === 'native' ? 0.6 : 1);
        return withAlpha(staleEpoch[i] ? pal.muted : baseColor(i), alpha);
      });
      const radius = (i) => (kind[i] === 'best' ? 3.8 : i === latestIndex ? 3.8 : kind[i] === 'fail' ? 4 : skin === 'paper' ? 2.8 : 2.6);
      const datasets = [{
        data: points.map(({ x, y, record }, i) => ({ x: columns ? columns.positions[i] : x, y, record })),
        showLine: false,
        pointRadius: isMarketLine ? 5 : points.map((_, i) => radius(i)),
        pointHoverRadius: 6,
        pointHitRadius: 8,
        pointStyle: isMarketLine ? 'circle' : kind.map((k) => (k === 'fail' ? 'crossRot' : 'circle')),
        pointBackgroundColor: isMarketLine ? 'transparent' : points.map((_, i) => (kind[i] === 'tainted' ? 'transparent' : stroke[i])),
        pointBorderColor: isMarketLine ? 'transparent' : stroke,
        pointHoverBorderColor: isMarketLine ? pal.ink : stroke,
        pointBorderWidth: isMarketLine ? 0 : kind.map((k) => (k === 'tainted' ? 1.4 : k === 'fail' ? 1.8 : 0)),
        pointHoverBorderWidth: 2,
      }];

      const clock = (ms) => {
        const at = new Date(Number(ms));
        const pad = (value) => String(value).padStart(2, '0');
        return `${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}:${pad(at.getMinutes())}`;
      };
      const tickFont = { size: skin === 'paper' ? 11 : 9, family: font };
      const grid = skin === 'native'
        ? { color: pal.grid, lineWidth: 0.8, tickColor: 'transparent', drawTicks: false }
        : { display: false };
      const linearAxis = (meta, scale, extra = {}) => ({
        type: scale ? 'logarithmic' : 'linear',
        ...extra,
        title: { display: false },
        ticks: {
          color: pal.muted, font: tickFont, maxTicksLimit: 6, padding: 4,
          callback: (value) => (meta?.source === 'time' ? clock(value) : formatTick(Number(value))),
        },
        border: { display: skin !== 'lab', color: skin === 'paper' ? pal.ink : pal.grid },
      });

      const axisLimits = (values, log) => {
        const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v) && (!log || v > 0));
        if (nums.length === 0) return null;
        const min = Math.min(...nums);
        const max = Math.max(...nums);
        const span = max - min || Math.abs(max) * 0.1 || 1;
        // Use the actual padded scale, so the first drag cannot jump to a
        // second, independently calculated data boundary.
        return { min: 'original', max: 'original', minRange: log ? 0 : span * 1e-4 };
      };
      const commits = columns && commitViewport(columns.labels);
      const xLimits = commits?.limits ?? axisLimits(points.map(({ x }) => x), xLog);
      const yLimits = axisLimits(points.map(({ y }) => y), yLog);
      const prior = previousPoints(points, { xKeys: epochX?.keys, yKeys: epochState?.keys });
      const latestReading = latestIndex >= 0 ? points[latestIndex] : null;
      const bestReading = best.best >= 0 ? points[best.best] : null;
      const tag = { native: [t('plot.best'), ''], lab: ['BEST ', 'NOW '], paper: [t('plot.bestHand'), t('plot.nowHand')], market: [t('plot.ath'), ''] }[skin] || ['', ''];
      const chart = new ChartJS(canvas.getContext('2d'), {
        type: isScatter ? 'scatter' : 'line',
        data: { datasets },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          layout: { padding: { top: 6, right: 8 } },
          interaction: { mode: 'nearest', intersect: true },
          font: { family: font },
          onClick: (_event, hits, instance) => {
            if (Date.now() < panSuppressionRef.current) return;
            const hit = hits[0];
            if (hit) onSelectRef.current?.(instance.data.datasets[hit.datasetIndex].data[hit.index].record.record_id);
          },
          plugins: {
            legend: { display: false },
            msOverlay: {
              skin, pal, mode: isScatter ? 'scatter' : 'line', path: pathOrder, showPath, step: historyX && showBest,
              best: best.series, bestIndex: isScatter ? -1 : best.best, frontier, corner, tail, latest: latestIndex, selected: -1,
              showFrontier,
              candles,
              volumes,
              ma,
              kinds: kind,
              stale: staleMask,
              showVolume,
              showMa,
              epochBreaks: epochState?.boundaries ?? [],
              epochLabel: t('plot.epochChange'),
              edges,
              cornerText: corner ? t(skin === 'lab' ? 'plot.idealLab' : 'plot.ideal') : '',
              labels: {
                best: !isScatter && bestReading ? `${tag[0]}${formatValue(bestReading.y)}` : '',
                latest: latestReading ? `${tag[1]}${isScatter ? shortCommit(latestReading.record) : formatValue(latestReading.y)}` : '',
              },
            },
            zoom: viewportGestures(
              { x: xLimits, y: yLimits },
              ({ chart: instance }) => {
                panSuppressionRef.current = Date.now() + 140;
                if (chartRef.current === instance) setZoomed(instance.isZoomedOrPanned());
              },
              () => {
                panSuppressionRef.current = Date.now() + 500;
              },
            ),
            tooltip: {
              backgroundColor: pal.tipBg, titleColor: pal.tipInk, bodyColor: pal.tipInk, footerColor: pal.tipInk,
              borderColor: skin === 'lab' ? pal.trace : skin === 'paper' ? pal.ink : skin === 'market' ? pal.grid : 'transparent', borderWidth: skin === 'native' ? 0 : 1,
              cornerRadius: skin === 'lab' || skin === 'market' ? 0 : skin === 'paper' ? 2 : 6, displayColors: false, padding: 8,
              titleFont: { family: font, size: skin === 'paper' ? 13 : 11, weight: '650' },
              bodyFont: { family: skin === 'paper' ? pal.font : font, size: 11 },
              callbacks: {
                title: (items) => {
                  const record = items[0]?.raw?.record;
                  const message = firstLine(record?.commit_message);
                  return `${hash(record)}${message ? ` · ${message.length > 42 ? `${message.slice(0, 41)}…` : message}` : ''}`;
                },
                label: (item) => {
                  const record = item.raw?.record;
                  const lines = [];
                  const before = prior.get(record?.record_id);
                  const value = `${formatValue(item.raw?.y)} ${unitOf(yMeta)}`.trim();
                  const dy = before?.dy;
                  const tone = deltaTone(dy, goalY);
                  const candle = isMarketLine ? candles[item.dataIndex] : null;
                  // The relative size is measured against the point the delta is
                  // measured from, so it always agrees with the arrow beside it.
                  const base = typeof item.raw?.y === 'number' && typeof dy === 'number' ? item.raw.y - dy : null;
                  const relative = relativeText(changeOf(dy, base));
                  const deltaPart = dy === null || dy === undefined
                    ? value
                    : `${value}   ${toneArrow[tone]} ${signed(dy)}${relative ? ` (${relative})` : ''} ${t('chart.since')} ${shortCommit(before.point.record)}`;
                  lines.push(deltaPart);
                  if (candle && candle.high !== candle.low) {
                    lines.push(`O ${formatValue(candle.open)} · H ${formatValue(candle.high)} · L ${formatValue(candle.low)} · C ${formatValue(candle.close)}`);
                  }
                  if (isScatter) lines.unshift(`${metricText(t, 'metric', xMeta)}: ${formatValue(item.raw?.x)} ${unitOf(xMeta)}`.trim());
                  const flags = [];
                  if (branches.length > 1 && record?.branch) flags.push(`⎇ ${record.branch}`);
                  if (record?.trust_level && record.trust_level !== 'VERIFIED') flags.push(record.trust_level);
                  if (record?.constraints_passed === false) flags.push(t('constraint.failed'));
                  if (flags.length) lines.push(flags.join(' · '));
                  return lines;
                },
              },
            },
          },
          scales: {
            x: commits
              ? {
                  ...commits.axis,
                  title: { display: false },
                  ticks: { color: pal.muted, font: { ...tickFont, family: skin === 'paper' ? pal.hand : pal.mono }, maxTicksLimit: 6, maxRotation: 0, autoSkip: true, callback: commits.tickLabel, padding: 4 },
                  grid: { display: false },
                  border: { display: skin !== 'lab', color: skin === 'paper' ? pal.ink : pal.grid },
                }
              : { ...linearAxis(xMeta, xLog, isScatter ? { grace: '8%' } : {}), grid: { display: false } },
            y: { ...linearAxis(yMeta, yLog, { grace: '10%' }), grid },
          },
        },
        plugins: [overlayPlugin],
      });
      chartRef.current = chart;
      resetZoomRef.current = () => {
        try { chart.resetZoom(); } catch { /* no view to reset */ }
        setZoomed(false);
      };
      setZoomed(false);
      return () => { chart.destroy(); chartRef.current = null; resetZoomRef.current = null; };
      // The signature covers every value the chart draws.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [signature, showReplay]);

    React.useEffect(() => {
      const chart = chartRef.current;
      if (!chart) return;
      const index = chart.data.datasets[0].data.findIndex(({ record }) => record.record_id === selectedId);
      chart.options.plugins.msOverlay.selected = index;
      chart.update('none');
      const p = index >= 0 && chart.getDatasetMeta(0).data[index];
      if (p && markRef.current) { markRef.current.style.left = `${p.x}px`; markRef.current.style.top = `${p.y}px`; }
    }, [signature, selectedId, showReplay]);

    // The zoom plugin owns the scale range; double-click returns to the data.
    React.useEffect(() => {
      const canvas = canvasRef.current;
      if (showReplay || !canvas) return undefined;
      const onDouble = () => resetZoomRef.current?.();
      canvas.addEventListener('dblclick', onDouble);
      return () => canvas.removeEventListener('dblclick', onDouble);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [signature, showReplay]);

    const stopCue = React.useRef(null);
    React.useLayoutEffect(() => () => stopCue.current?.(), [motion, cue, selectedId, signature]);
    React.useEffect(() => {
      const media = window.matchMedia?.('(prefers-reduced-motion: reduce)');
      const duration = cueDuration(previousCue.current, cue, motion, media?.matches);
      previousCue.current = cue;
      if (!duration || !selectedId) return;
      const vivid = motion === 'vivid';
      const animations = [hashRef.current?.animate?.([
        { outline: '2px solid currentColor', transform: vivid ? 'translateY(-2px)' : 'none' },
        { outline: '0 solid transparent', transform: 'none' },
      ], { duration, easing: 'ease-out' })];
      if (selectedPoint && chartRef.current) animations.push(markRef.current?.animate?.([
        { opacity: 1, transform: 'translate(-50%,-50%) scale(.8)' },
        { opacity: 0, transform: `translate(-50%,-50%) scale(${vivid ? 2.8 : 1.7})` },
      ], { duration, easing: 'ease-out' }));
      const stop = () => animations.forEach((a) => a?.cancel());
      const changed = () => { if (media.matches) stop(); };
      stopCue.current = stop;
      media?.addEventListener('change', changed);
      return () => { stop(); stopCue.current = null; media?.removeEventListener('change', changed); };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [motion, cue, selectedId, signature]);

    // ── Tier 1 · reading strip ────────────────────────────────────────────
    const latestRecord = latestIndex >= 0 ? points[latestIndex].record : null;
    const current = selected || latestRecord;
    const currentPoint = selected ? selectedPoint : (latestIndex >= 0 ? points[latestIndex] : null);
    const prior = previousPoints(points, { xKeys: epochX?.keys, yKeys: epochState?.keys });
    const before = current ? prior.get(current.record_id) : null;
    const strict = current && yMeta
      ? comparableDelta(records, current, activeY, {
          epochs: data.metric_epochs,
          derived: yMeta.kind === 'derived',
          rawDeps: yMeta.rawDeps,
        })
      : null;
    const dY = strict ? { delta: strict.delta, record: strict.record, base: strict.record?.values?.[activeY] } : before?.dy != null ? { delta: before.dy, record: before.point.record, base: before.point.y } : null;
    const dX = isScatter && before?.dx != null ? { delta: before.dx, record: before.point.record, base: before.point.x } : null;
    const readX = currentPoint ? currentPoint.x : current ? axisValue(current, xMeta) : null;
    const readY = currentPoint ? currentPoint.y : current?.values?.[activeY] ?? null;
    const pctOf = (d) => {
      const change = d ? changeOf(d.delta, d.base) : null;
      return change && change.percent !== null ? formatPercent(change.percent) : '';
    };
    const factorOf = (d) => {
      const change = d ? changeOf(d.delta, d.base) : null;
      return change ? formatFactor(change.factor) : '';
    };
    const deltaChip = (d, goal) => {
      if (!d) return null;
      const pct = pctOf(d), factor = factorOf(d);
      const title = [`${t('chart.since')} ${hash(d.record)}${factor ? ` · ${factor}` : ''}`].join('');
      return h('span', { className: 'ms-delta', 'data-tone': deltaTone(d.delta, goal), title },
        h('i', { 'aria-hidden': true }, toneArrow[deltaTone(d.delta, goal)]), ' ', signed(d.delta), pct ? ` (${pct})` : '', h('small', null, ` ${t('chart.since')} ${hash(d.record)}`));
    };
    const meter = (channel, meta, value, d, goal) => h('div', { className: 'ms-meter', 'data-ch': channel },
      h('span', { className: 'ms-meter-name' }, skin === 'lab' ? h('em', null, `CH${channel}`) : null, metricText(t, 'metric', meta), goalGlyph(goal) && h('span', { className: 'ms-goal' }, goalGlyph(goal))),
      h('span', { className: 'ms-meter-value' }, h('b', null, formatValue(value)), h('span', { className: 'ms-unit' }, unitOf(meta)), deltaChip(d, goal)));
    const issues = current ? [
      current.trust_level && current.trust_level !== 'VERIFIED' && current.trust_level !== 'ARTIFACT' ? current.trust_level : null,
      current.constraints_passed === false ? t('constraint.failed') : null,
    ].filter(Boolean) : [];
    const bestPoint = best.best >= 0 ? points[best.best] : null;
    const onFrontier = currentPoint && frontier.includes(points.indexOf(currentPoint));
    const ys = skin === 'market' && !isScatter ? points.map((p) => p.y).filter((v) => typeof v === 'number' && Number.isFinite(v)) : [];
    const rangeStats = ys.length > 1 ? [
      h('span', { key: 'hi', className: 'ms-mkt-stat' }, 'H ', h('b', null, formatValue(Math.max(...ys)))),
      h('span', { key: 'lo', className: 'ms-mkt-stat' }, 'L ', h('b', null, formatValue(Math.min(...ys)))),
    ] : [];
    const sub = isScatter
      ? (frontier.length ? [t('plot.frontierCount', { count: frontier.length }), current && h('b', { key: 'f' }, onFrontier ? t('plot.onFrontier') : t('plot.dominated'))] : [t('plot.noFrontier')])
      : [
          ...rangeStats,
          ...(bestPoint ? [h('span', { key: 'b', className: 'ms-best' }, skin === 'market' ? t('plot.ath') : `${t('plot.bestLabel')} `, h('b', null, formatValue(bestPoint.y)), ' ', h('code', null, hash(bestPoint.record))),
            current && bestPoint.record.record_id === current.record_id ? h('b', { key: 'is', className: 'ms-isbest' }, t('plot.isBest')) : null] : []),
        ];
    const readingBar = current && h('header', { className: 'ms-read' },
      h('div', { className: 'ms-read-kicker' },
        h('span', null, t(selected ? 'chart.selection' : 'chart.latest')), ' ', h('code', { ref: hashRef }, hash(current)),
        firstLine(current.commit_message) && h('span', { className: 'ms-read-msg', title: current.commit_message }, firstLine(current.commit_message)),
        selected && h('button', { type: 'button', className: 'ms-clear', onClick: () => onSelect?.(null), title: t('plot.backLatest'), 'aria-label': t('plot.backLatest') }, '×')),
      h('div', { className: 'ms-read-main' },
        isScatter && meter(2, xMeta, readX, dX, goalX),
        meter(1, yMeta, readY, dY, goalY)),
      (sub.length > 0 || issues.length > 0 || selectedEpochStale) && h('div', { className: 'ms-read-sub' }, ...sub,
        ...issues.map((issue) => h('span', { key: issue, className: 'ms-chip', 'data-tone': 'bad' }, issue)),
        selectedEpochStale && h('span', { key: 'epoch', className: 'ms-chip', 'data-tone': 'warn', title: t('plot.epochHint') }, t('plot.epochOlder')),
        current?.derived_recomputed?.length > 0 && h('span', { key: 'recomputed', className: 'ms-chip', title: t('plot.recomputedHint') }, t('plot.recomputed'))));

    // ── Tier 2 · selection note ───────────────────────────────────────────
    const flags = selected ? [
      selected.trust_level && selected.trust_level !== 'VERIFIED' ? selected.trust_level : null,
      selected.constraints_passed === false ? t('constraint.failed') : null,
      frontierAll.has(selected.record_id) ? t('plot.paretoAll') : null,
    ].filter(Boolean) : [];
    const note = selected && h('section', { className: 'ms-note', 'aria-label': t('chart.selection') },
      skin === 'paper' && h('i', { className: 'ms-tape', 'aria-hidden': true }),
      h('div', { className: 'ms-note-msg' }, selected.commit_message ? selected.commit_message : h('span', { className: 'ms-faint' }, t('chart.noCommitMessage'))),
      selected.hypothesis && h('div', { className: 'ms-note-hyp' }, h('small', null, t('archive.hypothesis')), h('span', null, selected.hypothesis)),
      !selectedPoint && h('div', { role: 'status', className: 'ms-faint' }, t('chart.missingValues')),
      flags.length > 0 && h('div', { className: 'ms-note-flags' }, flags.map((flag) => h('span', { key: flag, className: 'ms-chip', 'data-tone': flag === t('plot.paretoAll') ? 'good' : 'bad' }, flag))),
      h('div', { className: 'ms-note-actions' },
        hiddenByFilter && h('button', { type: 'button', onClick: () => setBranchFilter(null) }, t('chart.revealBranch')),
        h('button', { type: 'button', className: 'ms-primary', onClick: () => onDetails?.(selectedId) }, t('chart.details'), ' →')));

    if (yOptions.length === 0) {
      return h('div', { className: 'ms-plot', 'data-plot-skin': skin }, h('style', null, plotCss), h('p', { className: 'ms-faint' }, t('empty.metrics')), note);
    }

    const categoryName = (group) =>
      group.label || (hasMessage(t.language, `category.${group.id}`) ? t(`category.${group.id}`) : group.id);
    const groupedOptions = (list) => {
      const groups = [];
      const index = new Map();
      for (const option of list) {
        const id = option.category || 'other';
        let group = index.get(id);
        if (!group) { group = { id, label: option.categoryLabel || null, options: [] }; index.set(id, group); groups.push(group); }
        group.options.push(option);
      }
      return groups;
    };
    const opt = (option) => h('option', { key: option.key, value: option.key }, metricText(t, 'metric', option));
    const select = (which, value, list, onChange) => {
      const groups = groupedOptions(list);
      return h('select', { 'aria-label': which === 'x' ? t('chart.x') : t('chart.y'), value, onChange: (event) => onChange(event.target.value) },
        groups.length > 1 ? groups.map((group) => h('optgroup', { key: group.id, label: categoryName(group) }, group.options.map(opt))) : (groups[0]?.options ?? []).map(opt));
    };
    const scaleSwitch = (which, value, set, applicable) => h('span', { className: 'ms-scale', role: 'group', 'aria-label': `${which === 'x' ? t('chart.x') : t('chart.y')} ${t('chart.log')}` },
      h('span', { className: 'ms-scale-axis' }, which.toUpperCase()),
      ['linear', 'log'].map((scaleKind) => h('button', {
        key: scaleKind, type: 'button', 'aria-pressed': value === scaleKind, disabled: scaleKind === 'log' && !applicable,
        title: scaleKind === 'log' && !applicable ? t('chart.logUnavailable') : undefined, onClick: () => set(scaleKind),
      }, t(scaleKind === 'log' ? 'chart.log' : 'chart.lin'))));
    const check = (checked, set, text, disabled) => h('label', { className: 'ms-check' },
      h('input', { type: 'checkbox', checked, disabled, onChange: (event) => set(event.target.checked) }), text);

    const lineXIsNumeric = isScatter || activeX !== COMMIT_KEY;
    const more = h('details', { className: 'ms-pop ms-more' },
      h('summary', { title: t('plot.more'), 'aria-label': t('plot.more') }, skin === 'lab' ? 'MENU' : '⋯'),
      h('div', { className: 'ms-pop-body' },
        h('div', { className: 'ms-pop-row' }, lineXIsNumeric && scaleSwitch('x', xLog ? 'log' : 'linear', setXScale, xLogOk), scaleSwitch('y', yLog ? 'log' : 'linear', setYScale, yLogOk)),
        isScatter && check(showPath, setShowPath, t('plot.showPath')),
        isScatter && check(showFrontier, setShowFrontier, t('plot.frontierRing')),
        !isScatter && check(showBest, setShowBest, t('plot.bestEnvelope')),
        isMarketLine && check(showVolume, setShowVolume, t('plot.showVolume')),
        isMarketLine && check(showMa, setShowMa, t('plot.showMa')),
        check(colorSessions, setBySession, t('plot.bySession'), !multiSession),
        h('div', { className: 'ms-pop-row' },
          h('button', { type: 'button', className: 'ms-zoom-reset', disabled: !zoomed, onClick: () => resetZoomRef.current?.() }, t('plot.resetZoom')),
          h('small', { className: 'ms-faint' }, t('plot.zoomHint'))),
        points.length > 0 && h('label', { className: 'ms-pop-col' }, t('chart.choosePoint'),
          h('select', { value: selectedPoint && !hiddenByFilter ? selectedId : '', onChange: (event) => onSelect?.(event.target.value) },
            h('option', { value: '', disabled: true }, t('chart.choosePoint')),
            history.map((i, rank) => h('option', { key: points[i].record.record_id, value: points[i].record.record_id }, `${rank + 1}. ${hash(points[i].record)} · ${formatValue(points[i].y)}`))))));
    const legendItems = [
      ['dot', t('plot.key.verified')], ['ring', t('plot.key.tainted')], ['cross', t('plot.key.failed')],
      ['accent', t(isScatter ? 'plot.key.frontierPoint' : 'plot.key.best')],
      ...(isScatter
        ? [...(showFrontier ? [['frontier-ring', t('plot.key.frontierRing')]] : []), ['tail', t('plot.key.tail')]]
        : [['line', t('plot.key.path')], ...(historyX && showBest ? [['step', t('plot.key.step')]] : [])]),
      ['keys', t('plot.key.keyboard')],
    ];
    const help = h('details', { className: 'ms-pop ms-help' },
      h('summary', { title: t('plot.legend'), 'aria-label': t('plot.legend') }, skin === 'lab' ? 'HELP' : '?'),
      h('div', { className: 'ms-pop-body' }, h('ul', { className: 'ms-key' }, legendItems.map(([k, text]) => h('li', { key: k }, h('i', { 'data-k': k, 'aria-hidden': true }), text)))));

    const canAnimate = points.length >= 2;
    const replayBtn = h('button', {
      type: 'button',
      className: 'ms-replay-btn',
      disabled: !canAnimate,
      'aria-pressed': showReplay,
      title: canAnimate ? t(showReplay ? 'plot.replayExit' : 'plot.replay') : t('plot.animNeedPoints'),
      'aria-label': t('plot.replay'),
      onClick: () => setReplaying((prev) => !prev),
    }, skin === 'lab' ? (showReplay ? 'LIVE' : 'PLAY') : (showReplay ? '■' : '▶'));

    const controls = h('div', { className: 'ms-ctrl' },
      h('label', { className: 'ms-axis' }, h('span', null, t('chart.y')), select('y', activeY, yOptions, isScatter ? setScatterY : setLineY)),
      h('label', { className: 'ms-axis' }, h('span', null, t('chart.x')), select('x', activeX, isScatter ? yOptions : xOptions, isScatter ? setScatterX : setLineX)),
      h('span', { className: 'ms-ctrl-end' }, zoomed && !showReplay && h('button', { type: 'button', className: 'ms-zoom-reset', title: t('plot.zoomHint'), onClick: () => resetZoomRef.current?.() }, t('plot.resetZoom')), replayBtn, more, help));

    const legend = branches.length > 1 || filter !== null
      ? h('div', { className: 'ms-chips', role: 'group', 'aria-label': t('chart.branchLegend') },
          ...branches.map((branch) => h('button', {
            key: branch, type: 'button', 'aria-pressed': branch === filter,
            onClick: () => setBranchFilter(branch === filter ? null : branch),
          }, h('i', { style: { background: branchColor(branch) }, 'aria-hidden': true }), branch || '—')))
      : null;
    const sessionLegend = colorSessions
      ? h('div', { className: 'ms-chips ms-sessions' }, ...sessionGroups.map((group) => h('span', { key: group.sessionId || 'none' },
          h('i', { style: { background: sessionSwatch(group.sessionId) } }), `${String(group.sessionId || '—').slice(-6)} · ${group.points.length}`)))
      : null;

    function step(delta) {
      if (!history.length) return;
      const at = history.findIndex((i) => points[i].record.record_id === selectedId);
      const next = at < 0 ? (delta < 0 ? history.length - 1 : 0) : Math.min(history.length - 1, Math.max(0, at + delta));
      onSelect?.(points[history[next]].record.record_id);
    }
    const onKeyDown = (event) => {
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); step(event.key === 'ArrowLeft' ? -1 : 1); }
      else if (event.key === 'Enter' && selectedId) onDetails?.(selectedId);
      else if (event.key === 'Escape' && selectedId) onSelect?.(null);
    };
    const coverage = points.length < records.length ? t('chart.points', { used: points.length, total: records.length }) : null;

    const animScene = React.useMemo(() => {
      if (!showReplay) return null;
      const pal = plotRef.current && typeof window !== 'undefined' ? palette(plotRef.current) : {};
      return buildAnimScene({
        project: data.project || 'Milestone',
        mode: isScatter ? 'scatter' : 'line',
        skin,
        points,
        history,
        edges,
        columns,
        byCommit,
        xMeta,
        yMeta,
        xTitle: byCommit ? t('chart.axis.commitTitle') : metricText(t, 'metric', xMeta),
        yTitle: metricText(t, 'metric', yMeta),
        xUnit: unitOf(xMeta),
        yUnit: unitOf(yMeta),
        xGoalText: goalGlyph(goalX),
        yGoalText: goalGlyph(goalY),
        xLog,
        yLog,
        staleMask,
        epochBreaks: epochState?.boundaries ?? [],
        epochLabel: t('plot.epochChange'),
        corner,
        cornerText: corner ? t(skin === 'lab' ? 'plot.idealLab' : 'plot.ideal') : '',
        showBest,
        showFrontier,
        showPath,
        showVolume,
        showMa,
        marketPalette,
        colorSessions,
        palette: pal,
        labels: {
          best: t(skin === 'paper' ? 'plot.bestHand' : skin === 'market' ? 'plot.ath' : 'plot.best'),
          frontierCount: t('plot.frontierCount'),
          runs: t('plot.runs'),
          breakthrough: t('plot.breakthrough'),
          play: t('plot.play'),
          pause: t('plot.pause'),
          restart: t('plot.restart'),
          captions: t('plot.captions'),
        },
      });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [showReplay, signature, data.project]);

    return h('div', { className: 'ms-plot', 'data-plot-skin': skin, 'data-market-palette': marketPalette, 'data-mode': isScatter ? 'scatter' : 'line', ref: plotRef },
      h('style', null, plotCss),
      showReplay && animScene
        ? h(AnimPlayer, { scene: animScene, t, skin, onClose: () => setReplaying(false) })
        : h('div', { className: 'ms-screen' },
            skin === 'lab' && h('div', { className: 'ms-scope-top', 'aria-hidden': true },
              h('span', { className: 'ms-run' }, 'RUN'), h('span', null, isScatter ? 'XY' : 'Y–T'), h('span', null, `${points.length} pts`), h('span', null, yLog ? 'LOG' : 'LIN')),
            skin === 'market' && h('div', { className: 'ms-market-top' },
              h('span', { className: 'ms-mkt-badge' }, 'MKT'),
              h('span', null, isScatter ? 'FRONTIER' : 'K-LINE'),
              h('span', null, `${points.length} pts`),
              h('span', null, yLog ? 'LOG' : 'LIN'),
              h('button', {
                type: 'button',
                className: 'ms-mkt-pal',
                title: t('plot.marketPaletteTip'),
                'aria-label': t('plot.marketPaletteTip'),
                onClick: () => setMarketPalette?.(marketPalette === 'cn' ? 'intl' : 'cn'),
              }, h('i', { className: 'ms-mkt-up', 'aria-hidden': true }), h('i', { className: 'ms-mkt-dn', 'aria-hidden': true }), t(marketPalette === 'cn' ? 'plot.marketCn' : 'plot.marketIntl'))),
            readingBar,
            points.length
              ? h('div', { className: 'ms-canvas', tabIndex: 0, onKeyDown, title: t('plot.zoomHint'), 'aria-label': `${axisTitle(yMeta)} × ${axisTitle(xMeta)} · ${t('plot.key.keyboard')} · ${t('plot.zoomHint')}` },
                  h('canvas', { ref: canvasRef, role: 'img', 'aria-label': `${axisTitle(xMeta)} × ${axisTitle(yMeta)}` }),
                  h('i', { ref: markRef, className: 'ms-beacon', 'aria-hidden': true }))
              : h('p', { className: 'ms-faint' }, t('empty.points')),
            h('div', { className: 'ms-xname', 'aria-hidden': true }, byCommit ? t('chart.axis.commitTitle') : axisTitle(xMeta))),
      controls,
      legend,
      sessionLegend,
      coverage && h('div', { className: 'ms-faint ms-coverage' }, coverage),
      !showReplay && note,
    );
  };
}
