import { formatTick, niceScale, shortCommit } from './chart-math.js';
import { buildCandles, buildVolumes, deltaTone, eligibleRecord, formatPercent, frontier2d, movingAverage, sessionSwatch } from './chart-presentation.js';

const firstLine = (text) => String(text || '').split('\n')[0].trim();
const clamp01 = (v) => Math.max(0, Math.min(1, v));

function fmtVal(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  const n = Number(value);
  if (Number.isInteger(n)) return String(n);
  const abs = Math.abs(n);
  return n.toFixed(abs >= 100 ? 1 : abs >= 1 ? 2 : 3);
}

function fmtSigned(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '';
  return `${value > 0 ? '+' : value < 0 ? '−' : '±'}${fmtVal(Math.abs(value))}`;
}

function fmtClock(ms) {
  const at = new Date(Number(ms));
  const pad = (v) => String(v).padStart(2, '0');
  return `${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

function buildNumericScale(values, { log = false, isTime = false, grace = 0.08 } = {}) {
  const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v) && (!log || v > 0));
  if (!nums.length) {
    return {
      log: false,
      norm: () => 0.5,
      ticks: [{ pos: 0, text: '0' }, { pos: 1, text: '1' }],
    };
  }
  const rawMin = Math.min(...nums);
  const rawMax = Math.max(...nums);
  if (log) {
    const lMin = Math.log10(rawMin);
    const lMax = Math.log10(rawMax);
    const span = lMax - lMin || 0.6;
    const minL = Math.floor((lMin - span * 0.05) * 2) / 2;
    const maxL = Math.ceil((lMax + span * 0.05) * 2) / 2;
    const lo = minL === maxL ? minL - 0.5 : minL;
    const hi = minL === maxL ? maxL + 0.5 : maxL;
    const ticks = [];
    const decStart = Math.floor(lo);
    const decEnd = Math.ceil(hi);
    const mults = decEnd - decStart <= 2 ? [1, 2, 5] : [1];
    for (let d = decStart; d <= decEnd; d++) {
      for (const m of mults) {
        const val = m * 10 ** d;
        const lv = Math.log10(val);
        if (lv >= lo - 1e-6 && lv <= hi + 1e-6) {
          ticks.push({ pos: clamp01((lv - lo) / (hi - lo)), text: formatTick(val) });
        }
      }
    }
    return {
      log: true,
      norm: (v) => (typeof v === 'number' && v > 0 ? clamp01((Math.log10(v) - lo) / (hi - lo)) : 0),
      ticks: ticks.slice(0, 7),
    };
  }
  const span = rawMax - rawMin || Math.abs(rawMax) * 0.1 || 1;
  let lo = rawMin - span * grace;
  if (rawMin >= 0 && lo < 0) lo = 0;
  const hi = rawMax + span * grace;
  const scale = niceScale(lo, hi, 4);
  const denom = scale.max - scale.min || 1;
  // Thin ticks if niceScale produced more than 6.
  const stride = scale.ticks.length > 6 ? Math.ceil(scale.ticks.length / 5) : 1;
  const ticks = scale.ticks
    .filter((_, i, arr) => i === 0 || i === arr.length - 1 || i % stride === 0)
    .map((v) => ({ pos: clamp01((v - scale.min) / denom), text: isTime ? fmtClock(v) : formatTick(v) }));
  return {
    log: false,
    norm: (v) => (typeof v === 'number' && Number.isFinite(v) ? clamp01((v - scale.min) / denom) : 0.5),
    ticks,
  };
}

function buildCommitScale(labels) {
  const n = Math.max(1, labels.length);
  const pad = n === 1 ? 0.5 : 0.35;
  const lo = -pad;
  const hi = (n - 1) + pad;
  const denom = hi - lo || 1;
  const maxTicks = 6;
  const stride = n > maxTicks ? Math.ceil(n / maxTicks) : 1;
  const ticks = [];
  for (let i = 0; i < n; i += stride) {
    ticks.push({ pos: clamp01((i - lo) / denom), text: labels[i] });
  }
  if (n > 1 && (n - 1) % stride !== 0) {
    const lastPos = clamp01((n - 1 - lo) / denom);
    if (!ticks.length || lastPos - ticks[ticks.length - 1].pos > 0.12) {
      ticks.push({ pos: lastPos, text: labels[n - 1] });
    }
  }
  return {
    log: false,
    norm: (col) => clamp01((col - lo) / denom),
    ticks,
  };
}

const better = (goal, a, b) => (goal === 'maximize' ? a > b : a < b);

/**
 * Build a locked-scale, JSON-serializable animation scene from live chart state.
 * Shared by in-panel replay, GIF frame capture, and standalone HTML export.
 */
export function buildAnimScene({
  project = 'Milestone',
  mode = 'line',
  skin = 'native',
  points = [],
  history = [],
  edges = [],
  columns = null,
  byCommit = false,
  xMeta = null,
  yMeta = null,
  xTitle = '',
  yTitle = '',
  xUnit = '',
  yUnit = '',
  xGoalText = '',
  yGoalText = '',
  xLog = false,
  yLog = false,
  staleMask = [],
  epochBreaks = [],
  epochLabel = '',
  corner = null,
  cornerText = '',
  showBest = true,
  showFrontier = true,
  showPath = false,
  showVolume = false,
  showMa = false,
  marketPalette = 'intl',
  colorSessions = false,
  palette = {},
  labels = {},
}) {
  const isScatter = mode === 'scatter';
  const goalX = isScatter ? (xMeta?.goal || 'none') : 'none';
  const goalY = yMeta?.goal || 'none';
  const orderIndices = byCommit
    ? points.map((_, i) => i)
    : (history.length === points.length ? history : points.map((_, i) => i));

  const xScale = byCommit && columns
    ? buildCommitScale(columns.labels)
    : buildNumericScale(points.map((p) => p.x), { log: xLog, isTime: xMeta?.source === 'time', grace: isScatter ? 0.08 : 0.04 });
  const yScale = buildNumericScale(points.map((p) => p.y), { log: yLog, isTime: yMeta?.source === 'time', grace: 0.1 });

  const ptToStep = new Map(orderIndices.map((ptIdx, stepIdx) => [ptIdx, stepIdx]));
  const isMarketLine = skin === 'market' && !isScatter;
  const candles = isMarketLine ? buildCandles(points, { edges, byCommit, goal: goalY, epochBreaks, staleMask }) : [];
  const volumes = isMarketLine && showVolume ? buildVolumes(points, candles) : [];
  const ma = isMarketLine && showMa ? movingAverage(points, 5, staleMask) : [];

  const steps = [];
  const prefixPoints = [];
  const prefixStale = [];
  let bestVal = null;
  let bestStep = -1;
  let prevNonStaleY = null;
  let firstEligible = null;

  for (let s = 0; s < orderIndices.length; s++) {
    const ptIdx = orderIndices[s];
    const p = points[ptIdx];
    const rec = p.record || {};
    const stale = Boolean(staleMask[ptIdx]);
    const xRaw = byCommit && columns ? columns.positions[ptIdx] : p.x;
    const nx = xScale.norm(xRaw);
    const ny = yScale.norm(p.y);
    const hash = shortCommit(rec);
    const msg = firstLine(rec.commit_message);
    const hyp = firstLine(rec.hypothesis);
    const caption = msg || hyp;

    let kind = 'plain';
    if (rec.constraints_passed === false) kind = 'fail';
    else if (!eligibleRecord(rec) && rec.trust_level !== 'VERIFIED' && rec.trust_level !== 'ARTIFACT') kind = 'tainted';

    const canLead = !stale && eligibleRecord(rec) && typeof p.y === 'number' && Number.isFinite(p.y);
    if (canLead && !firstEligible) firstEligible = { step: s, y: p.y, hash };

    let isBreakthrough = false;
    if (!isScatter && (goalY === 'minimize' || goalY === 'maximize') && canLead) {
      if (bestVal === null) {
        bestVal = p.y;
        bestStep = s;
      } else if (better(goalY, p.y, bestVal)) {
        bestVal = p.y;
        bestStep = s;
        isBreakthrough = true;
      }
    }

    prefixPoints.push(p);
    prefixStale.push(stale);
    let frontierSteps = [];
    if (isScatter && goalX !== 'none' && goalY !== 'none') {
      frontierSteps = frontier2d(prefixPoints, goalX, goalY, prefixStale);
      if (s > 0 && canLead && frontierSteps.includes(s)) isBreakthrough = true;
    }

    const dy = !stale && prevNonStaleY !== null && typeof p.y === 'number' ? p.y - prevNonStaleY : null;
    const pctBase = prevNonStaleY;
    if (!stale && typeof p.y === 'number' && Number.isFinite(p.y)) prevNonStaleY = p.y;
    const candle = isMarketLine ? candles[ptIdx] : null;
    const pct = candle ? candle.pct : (dy !== null && pctBase !== null && pctBase !== 0 ? (dy / Math.abs(pctBase)) * 100 : null);

    steps.push({
      nx,
      ny,
      xText: byCommit ? hash : (xMeta?.source === 'time' ? fmtClock(p.x) : fmtVal(p.x)),
      yText: fmtVal(p.y),
      hash,
      message: caption,
      hypothesis: hyp,
      branch: rec.branch || '',
      kind,
      stale,
      sessionColor: colorSessions ? sessionSwatch(rec.session_id) : null,
      deltaText: dy !== null ? fmtSigned(dy) : '',
      deltaTone: dy !== null ? deltaTone(dy, goalY) : 'none',
      pctText: skin === 'market' ? formatPercent(pct) : '',
      openNy: candle ? yScale.norm(candle.open) : null,
      highNy: candle ? yScale.norm(candle.high) : null,
      lowNy: candle ? yScale.norm(candle.low) : null,
      candleTone: candle ? candle.tone : 'none',
      vol: isMarketLine && showVolume ? (volumes[ptIdx] ?? 0) : 0,
      maNy: isMarketLine && showMa && typeof ma[ptIdx] === 'number' ? yScale.norm(ma[ptIdx]) : null,
      runningBestNy: !stale && bestVal !== null ? yScale.norm(bestVal) : null,
      runningBestText: !stale && bestVal !== null ? fmtVal(bestVal) : '',
      bestStepSoFar: bestStep,
      frontierSteps,
      isBreakthrough,
    });
  }

  // Mark overall best / final frontier steps for end styling.
  if (!isScatter && bestStep >= 0) steps[bestStep].isFinalBest = true;
  const finalFrontier = isScatter && steps.length ? new Set(steps[steps.length - 1].frontierSteps) : new Set();
  for (const idx of finalFrontier) {
    if (steps[idx]) steps[idx].isFinalBest = true;
  }

  // Translate DAG branch edges into step indices.
  const animEdges = [];
  if (byCommit && edges.length) {
    for (const edge of edges) {
      const from = ptToStep.get(edge.from);
      const to = ptToStep.get(edge.to);
      if (from !== undefined && to !== undefined && from < to) {
        animEdges.push({ from, to, color: edge.color || null, dashed: from !== to - 1 });
      }
    }
  }

  // Translate metric-definition epoch cuts into normalized X positions.
  const animEpochs = [];
  if (!isScatter && epochBreaks.length) {
    for (const cut of epochBreaks) {
      const sBefore = ptToStep.get(cut - 1);
      const sAfter = ptToStep.get(cut);
      if (sBefore === undefined || sAfter === undefined) continue;
      const a = steps[sBefore].nx;
      const b = steps[sAfter].nx;
      animEpochs.push({ nx: a === b ? Math.max(0.01, b - 0.02) : (a + b) / 2, atStep: sAfter });
    }
  }

  // Finale summary card values.
  const startRef = firstEligible || (steps.length ? { step: 0, y: points[orderIndices[0]]?.y, hash: steps[0].hash } : null);
  const netDelta = !isScatter && startRef && bestVal !== null && Number.isFinite(startRef.y) ? bestVal - startRef.y : null;

  return {
    version: 1,
    project,
    mode,
    skin,
    byCommit,
    xTitle,
    yTitle,
    xUnit,
    yUnit,
    xGoalText,
    yGoalText,
    goalX,
    goalY,
    xLog,
    yLog,
    xTicks: xScale.ticks,
    yTicks: yScale.ticks,
    steps,
    edges: animEdges,
    epochs: animEpochs,
    epochLabel,
    corner,
    cornerText,
    showBest: Boolean(!isScatter && (byCommit || xMeta?.source === 'time') && showBest && goalY !== 'none'),
    showFrontier: Boolean(isScatter && showFrontier && goalX !== 'none' && goalY !== 'none'),
    showPath: Boolean(showPath),
    showVolume: Boolean(isMarketLine && showVolume),
    showMa: Boolean(isMarketLine && showMa),
    marketPalette: marketPalette === 'cn' ? 'cn' : 'intl',
    colorSessions: Boolean(colorSessions),
    palette,
    labels,
    summary: {
      total: steps.length,
      startText: startRef ? fmtVal(startRef.y) : '—',
      bestText: bestVal !== null ? fmtVal(bestVal) : (steps.length ? steps[steps.length - 1].yText : '—'),
      bestHash: bestStep >= 0 ? steps[bestStep].hash : (steps.length ? steps[steps.length - 1].hash : '—'),
      netDeltaText: netDelta !== null ? fmtSigned(netDelta) : '',
      netDeltaTone: netDelta !== null ? deltaTone(netDelta, goalY) : 'none',
      frontierCount: finalFrontier.size,
    },
  };
}
