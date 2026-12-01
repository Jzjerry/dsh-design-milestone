/**
 * Canvas overlays for the Milestone chart. Chart.js draws only the points (so
 * hit-testing and tooltips stay native); this plugin draws everything that
 * carries the reading style: the measured path, the best-so-far step, the 2-D
 * frontier, the comet tail, the selection cursor and the direct labels.
 *
 * Skins:
 *   native – quiet host-token lines.
 *   lab    – an oscilloscope: graticule, phosphor glow, channel colours, cursors.
 *   paper  – a notebook: wobbly ink, highlighter frontier, hand-circled marks.
 *   market – a trading terminal: OHLC candles, last-price line, optional volume & MA5.
 */

let probe;
/** Any CSS colour → rgba() with the given alpha (uses canvas normalisation). */
export function withAlpha(color, alpha) {
  probe ??= globalThis.document?.createElement?.('canvas')?.getContext?.('2d');
  if (!probe || !color) return color;
  probe.fillStyle = '#000';
  probe.fillStyle = color;
  const value = String(probe.fillStyle);
  if (value.startsWith('#')) {
    const hex = value.length === 4 ? value[1] + value[1] + value[2] + value[2] + value[3] + value[3] : value.slice(1);
    const n = parseInt(hex, 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
  }
  const m = value.match(/rgba?\(([^)]+)\)/);
  if (!m) return color;
  const parts = m[1].split(',').map((s) => s.trim());
  const baseAlpha = parts.length > 3 ? Number(parts[3]) : 1;
  return `rgba(${parts[0]},${parts[1]},${parts[2]},${Number((baseAlpha * alpha).toFixed(3))})`;
}

// Deterministic jitter so a hand-drawn line does not shimmer between redraws.
function noise(seed) {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

function trace(ctx, pts, skin, seed = 1) {
  if (pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  if (skin !== 'paper') {
    for (const p of pts.slice(1)) ctx.lineTo(p.x, p.y);
  } else {
    // Ink drifts a little perpendicular to the stroke, as a hand would.
    let k = seed;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      // Zoomed-outside endpoints can be millions of pixels apart; canvas
      // clipping alone does not bound the work spent subdividing the line.
      const steps = Math.min(128, Math.max(1, Math.round(len / 9)));
      const nx = -(b.y - a.y) / (len || 1), ny = (b.x - a.x) / (len || 1);
      for (let s = 1; s <= steps; s++) {
        const f = s / steps;
        const j = s === steps ? 0 : (noise(k++) - 0.5) * 1.6;
        ctx.lineTo(a.x + (b.x - a.x) * f + nx * j, a.y + (b.y - a.y) * f + ny * j);
      }
    }
  }
  ctx.stroke();
}

function style(ctx, { color, width = 1, alpha = 1, glow = 0, dash = null, cap = 'round' }) {
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.globalAlpha = alpha;
  ctx.lineCap = cap;
  ctx.lineJoin = 'round';
  ctx.setLineDash(dash || []);
  ctx.shadowBlur = glow;
  ctx.shadowColor = glow ? color : 'transparent';
}

function handCircle(ctx, x, y, r, seed) {
  ctx.beginPath();
  const turns = 1.15;
  for (let i = 0; i <= 28; i++) {
    const a = -0.6 + (i / 28) * Math.PI * 2 * turns;
    const rr = r + (noise(seed + i) - 0.5) * 2.2 + i * 0.06;
    const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr * 0.86;
    if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
  }
  ctx.stroke();
}

function graticule(ctx, area, pal) {
  const { left, right, top, bottom } = area;
  const w = right - left, h = bottom - top;
  const cols = 10, rows = 8;
  ctx.save();
  style(ctx, { color: pal.grid, width: 1, alpha: 0.55, dash: [1, 3], cap: 'butt' });
  ctx.beginPath();
  for (let i = 1; i < cols; i++) { const x = Math.round(left + (w * i) / cols) + 0.5; ctx.moveTo(x, top); ctx.lineTo(x, bottom); }
  for (let i = 1; i < rows; i++) { const y = Math.round(top + (h * i) / rows) + 0.5; ctx.moveTo(left, y); ctx.lineTo(right, y); }
  ctx.stroke();
  // Centre axes carry minor ticks, like a real CRT graticule.
  style(ctx, { color: pal.grid, width: 1, alpha: 0.8, cap: 'butt' });
  const cx = Math.round(left + w / 2) + 0.5, cy = Math.round(top + h / 2) + 0.5;
  ctx.beginPath();
  for (let i = 1; i < cols * 5; i++) { const x = left + (w * i) / (cols * 5); ctx.moveTo(x, cy - 2); ctx.lineTo(x, cy + 2); }
  for (let i = 1; i < rows * 5; i++) { const y = top + (h * i) / (rows * 5); ctx.moveTo(cx - 2, y); ctx.lineTo(cx + 2, y); }
  ctx.stroke();
  style(ctx, { color: pal.grid, width: 1, alpha: 0.9, cap: 'butt' });
  ctx.strokeRect(left + 0.5, top + 0.5, w - 1, h - 1);
  ctx.restore();
}

function marketGrid(ctx, area, pal) {
  const { left, right, top, bottom } = area;
  const w = right - left, h = bottom - top;
  ctx.save();
  style(ctx, { color: pal.grid, width: 1, alpha: 0.75, cap: 'butt' });
  ctx.beginPath();
  for (let i = 1; i < 6; i++) {
    const x = Math.round(left + (w * i) / 6) + 0.5;
    ctx.moveTo(x, top); ctx.lineTo(x, bottom);
  }
  for (let i = 1; i < 5; i++) {
    const y = Math.round(top + (h * i) / 5) + 0.5;
    ctx.moveTo(left, y); ctx.lineTo(right, y);
  }
  ctx.stroke();
  ctx.restore();
}

function candleWidth(pts) {
  const xs = [];
  for (const p of pts) {
    if (p && !p.skip && Number.isFinite(p.x)) xs.push(p.x);
  }
  xs.sort((a, b) => a - b);
  let minGap = Infinity;
  for (let i = 1; i < xs.length; i++) {
    const gap = xs[i] - xs[i - 1];
    if (gap > 2 && gap < minGap) minGap = gap;
  }
  if (!Number.isFinite(minGap)) return 10;
  return Math.max(4, Math.min(16, Math.round(minGap * 0.62)));
}

function marketToneColor(tone, pal) {
  return tone === 'good' ? pal.good : tone === 'bad' ? pal.bad : pal.muted;
}

function label(ctx, area, pal, skin, x, y, text, color, place = 'above') {
  ctx.save();
  const size = skin === 'paper' ? 13 : 10;
  const weight = skin === 'paper' ? '400' : '650';
  ctx.font = `${weight} ${size}px ${skin === 'native' ? pal.font : skin === 'lab' ? pal.mono : pal.hand}`;
  const width = ctx.measureText(text).width;
  let tx = x + 7, ty = place === 'above' ? y - 9 : y + 16;
  if (tx + width > area.right - 2) tx = x - 7 - width;
  if (ty - size < area.top + 1) ty = y + 16;
  if (ty > area.bottom - 2) ty = y - 9;
  if (skin === 'lab') {
    style(ctx, { color: pal.screen, alpha: 0.85 });
    ctx.fillRect(tx - 3, ty - size, width + 6, size + 4);
    style(ctx, { color, alpha: 1, glow: pal.glow });
  } else if (skin === 'native') {
    style(ctx, { color: pal.surface, alpha: 0.85 });
    ctx.fillRect(tx - 2, ty - size + 1, width + 4, size + 2);
    style(ctx, { color, alpha: 1 });
  } else {
    style(ctx, { color, alpha: 1 });
  }
  ctx.fillText(text, tx, ty);
  ctx.restore();
}

const arrows = { 'left-top': '↖', 'right-top': '↗', 'left-bottom': '↙', 'right-bottom': '↘' };

export const overlayPlugin = {
  id: 'msOverlay',
  beforeDatasetsDraw(chart) {
    const cfg = chart.options.plugins?.msOverlay;
    if (!cfg) return;
    const { ctx, chartArea: area } = chart;
    const { skin, pal } = cfg;
    const pts = chart.getDatasetMeta(0)?.data ?? [];
    const at = (i) => pts[i] && !pts[i].skip && Number.isFinite(pts[i].x) && Number.isFinite(pts[i].y) ? pts[i] : null;
    const list = (indices) => indices.map(at).filter(Boolean);
    if (skin === 'lab') graticule(ctx, area, pal);
    else if (skin === 'market') marketGrid(ctx, area, pal);
    ctx.save();
    ctx.beginPath();
    ctx.rect(area.left, area.top, area.right - area.left, area.bottom - area.top);
    ctx.clip();

    // 1 · measured path: candlesticks in market Trend, DAG edges on commit axis,
    // or one polyline through the plotted points.
    if (skin === 'market' && cfg.mode === 'line' && cfg.candles?.length && chart.scales.y) {
      const yScale = chart.scales.y;
      const cw = candleWidth(pts);
      const half = cw / 2;
      const volMaxH = (area.bottom - area.top) * 0.18;

      // Optional bottom volume histogram (off by default).
      if (cfg.showVolume && cfg.volumes?.length) {
        for (let i = 0; i < pts.length; i++) {
          const p = at(i), c = cfg.candles[i];
          const v = cfg.volumes[i];
          if (!p || !c || !(v > 0)) continue;
          const col = cfg.stale?.[i] ? pal.muted : marketToneColor(c.tone, pal);
          const vh = Math.max(2, v * volMaxH);
          style(ctx, { color: col, alpha: cfg.stale?.[i] ? 0.14 : 0.28 });
          ctx.fillRect(p.x - half, area.bottom - vh, cw, vh);
        }
      }

      // OHLC candlestick bars & wicks.
      for (let i = 0; i < pts.length; i++) {
        const p = at(i), c = cfg.candles[i];
        if (!p || !c) continue;
        const stale = Boolean(cfg.stale?.[i]);
        const kind = cfg.kinds?.[i] || 'plain';
        const col = stale ? pal.muted : marketToneColor(c.tone, pal);
        const alpha = stale ? 0.42 : 0.95;
        const yOpen = yScale.getPixelForValue(c.open);
        const yClose = p.y;
        const yHigh = yScale.getPixelForValue(c.high);
        const yLow = yScale.getPixelForValue(c.low);
        const x = Math.round(p.x) + 0.5;

        // Wick
        style(ctx, { color: col, width: 1.2, alpha, cap: 'butt' });
        ctx.beginPath();
        ctx.moveTo(x, yHigh);
        ctx.lineTo(x, yLow);
        ctx.stroke();

        // Body
        const top = Math.min(yOpen, yClose);
        const bodyH = Math.abs(yClose - yOpen);
        if (bodyH < 1.5) {
          style(ctx, { color: col, width: 1.8, alpha, cap: 'butt' });
          ctx.beginPath();
          ctx.moveTo(p.x - half, yClose);
          ctx.lineTo(p.x + half, yClose);
          ctx.stroke();
        } else if (kind === 'tainted') {
          style(ctx, { color: pal.screen, alpha: 1 });
          ctx.fillRect(p.x - half, top, cw, bodyH);
          style(ctx, { color: col, width: 1.4, alpha, cap: 'butt' });
          ctx.strokeRect(p.x - half + 0.5, top + 0.5, Math.max(1, cw - 1), Math.max(1, bodyH - 1));
        } else {
          style(ctx, { color: col, alpha });
          ctx.fillRect(p.x - half, top, cw, bodyH);
        }

        // Circuit-breaker × on hard-constraint failure.
        if (kind === 'fail') {
          style(ctx, { color: pal.bad, width: 1.8, alpha: 1 });
          const r = 4.2;
          ctx.beginPath();
          ctx.moveTo(p.x - r, yClose - r); ctx.lineTo(p.x + r, yClose + r);
          ctx.moveTo(p.x + r, yClose - r); ctx.lineTo(p.x - r, yClose + r);
          ctx.stroke();
        }
      }

      // Optional MA5 golden moving-average ribbon (off by default).
      if (cfg.showMa && cfg.ma?.length) {
        const seg = [];
        const flush = () => {
          if (seg.length > 1) {
            style(ctx, { color: pal.accent, width: 1.4, alpha: 0.92 });
            trace(ctx, seg, 'native');
          }
          seg.length = 0;
        };
        for (let i = 0; i < pts.length; i++) {
          const p = at(i), mv = cfg.ma[i];
          if (!p || mv === null || mv === undefined) { flush(); continue; }
          seg.push({ x: p.x, y: yScale.getPixelForValue(mv) });
        }
        flush();
      }
    } else if (cfg.edges?.length && cfg.mode === 'line') {
      for (const edge of cfg.edges) {
        const a = at(edge.from), b = at(edge.to);
        if (!a || !b) continue;
        style(ctx, {
          color: edge.color ?? pal.trace,
          width: skin === 'paper' ? 1.6 : 1.4,
          alpha: skin === 'lab' ? 0.9 : 0.75,
          dash: edge.from === edge.to - 1 ? undefined : [4, 3],
          glow: skin === 'lab' ? pal.glow : 0,
        });
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    } else if (cfg.path.length > 1 && (cfg.mode === 'line' || cfg.showPath)) {
      const line = skin === 'lab' ? { color: pal.trace, width: 1.5, alpha: cfg.mode === 'line' ? 0.95 : 0.5, glow: pal.glow }
        : skin === 'paper' ? { color: pal.trace, width: 1.3, alpha: 0.8 }
          : { color: pal.trace, width: 1, alpha: cfg.mode === 'line' ? 0.5 : 0.3 };
      style(ctx, line);
      trace(ctx, list(cfg.path), skin, 3);
    }

    // 2 · best-so-far step line (history-ordered X only).
    if (cfg.mode === 'line' && cfg.step && chart.scales.y) {
      const y = chart.scales.y;
      const steps = [];
      for (const i of cfg.path) {
        const p = at(i), value = cfg.best[i];
        if (!p || value === null || value === undefined) continue;
        const py = y.getPixelForValue(value);
        if (steps.length) steps.push({ x: p.x, y: steps[steps.length - 1].y });
        steps.push({ x: p.x, y: py });
      }
      if (steps.length > 1) {
        style(ctx, skin === 'lab' ? { color: pal.accent2, width: 1.4, alpha: 0.95, glow: pal.glow }
          : skin === 'paper' ? { color: pal.accent2, width: 1.4, alpha: 0.85, dash: [5, 3] }
            : skin === 'market' ? { color: pal.accent, width: 1.2, alpha: 0.85, dash: [4, 3] }
              : { color: pal.accent, width: 1.5, alpha: 0.9 });
        trace(ctx, steps, skin, 11);
      }
    }

    // 3 · 2-D frontier: a red ring (or golden ring in Trading desk) per non-dominated point.
    if (cfg.mode === 'scatter' && cfg.showFrontier !== false) {
      for (const p of list(cfg.frontier)) {
        const radius = skin === 'paper' ? 8 : skin === 'lab' ? 7.5 : 7;
        style(ctx, {
          color: skin === 'market' ? pal.accent : pal.bad,
          width: skin === 'paper' ? 1.8 : 1.6,
          alpha: skin === 'lab' ? 0.95 : 0.9,
          glow: skin === 'lab' ? pal.glow : 0,
        });
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // 4 · comet tail into the latest point (scatter).
    if (cfg.mode === 'scatter' && !cfg.showPath && cfg.tail.length > 1) {
      const tail = list(cfg.tail);
      for (let k = 1; k < tail.length; k++) {
        const fade = 0.15 + (0.55 * k) / (tail.length - 1);
        style(ctx, skin === 'lab' ? { color: pal.trace, width: 1.3, alpha: fade, glow: pal.glow }
          : skin === 'paper' ? { color: pal.trace, width: 1.2, alpha: fade, dash: [3, 3] }
            : { color: pal.trace, width: 1.2, alpha: fade });
        trace(ctx, [tail[k - 1], tail[k]], skin, k * 5);
      }
    }

    // 5 · selected point's own history neighbours (scatter).
    const sel = cfg.selected >= 0 ? cfg.path.indexOf(cfg.selected) : -1;
    if (cfg.mode === 'scatter' && !cfg.showPath && sel >= 0) {
      const seg = list(cfg.path.slice(Math.max(0, sel - 1), sel + 2));
      style(ctx, { color: skin === 'lab' ? pal.cursor : pal.accent, width: 1.2, alpha: 0.7, dash: [4, 3], glow: skin === 'lab' ? pal.glow : 0 });
      trace(ctx, seg, skin === 'paper' ? 'paper' : 'native', 21);
    }
    ctx.restore();
  },

  afterDatasetsDraw(chart) {
    const cfg = chart.options.plugins?.msOverlay;
    if (!cfg) return;
    const { ctx, chartArea: area } = chart;
    const { skin, pal } = cfg;
    const pts = chart.getDatasetMeta(0)?.data ?? [];
    const at = (i) => {
      const p = pts[i];
      return p && !p.skip && p.x >= area.left && p.x <= area.right && p.y >= area.top && p.y <= area.bottom ? p : null;
    };

    // Direct labels: only the best and the latest reading.
    const best = at(cfg.bestIndex), latest = at(cfg.latest);
    if (skin === 'market' && cfg.mode === 'line' && latest && cfg.labels.latest) {
      const lastCandle = cfg.candles?.[cfg.latest];
      const tagCol = marketToneColor(lastCandle?.tone || 'good', pal);
      ctx.save();
      style(ctx, { color: tagCol, width: 1, alpha: 0.65, dash: [3, 3], cap: 'butt' });
      ctx.beginPath();
      ctx.moveTo(area.left, latest.y); ctx.lineTo(area.right, latest.y);
      ctx.stroke();
      ctx.font = `700 9.5px ${pal.mono}`;
      const tw = ctx.measureText(cfg.labels.latest).width;
      const pw = tw + 10, ph = 15;
      const px = area.right - pw, py = Math.max(area.top, Math.min(area.bottom - ph, latest.y - ph / 2));
      style(ctx, { color: tagCol, alpha: 0.95 });
      ctx.fillRect(px, py, pw, ph);
      style(ctx, { color: '#0b0e11', alpha: 1 });
      ctx.textBaseline = 'middle';
      ctx.fillText(cfg.labels.latest, px + 5, py + ph / 2);
      ctx.restore();
    } else {
      if (best && cfg.labels.best) label(ctx, area, pal, skin, best.x, best.y, cfg.labels.best, skin === 'native' ? pal.accent : pal.accent2, 'below');
      if (latest && cfg.labels.latest && cfg.latest !== cfg.bestIndex) label(ctx, area, pal, skin, latest.x, latest.y, cfg.labels.latest, skin === 'lab' ? pal.trace : pal.ink);
    }
    if (skin === 'market' && best && cfg.labels.best && cfg.mode === 'line') {
      label(ctx, area, pal, 'lab', best.x, best.y, cfg.labels.best, pal.accent, 'above');
    }
    if (skin === 'paper' && best) {
      ctx.save();
      style(ctx, { color: pal.accent2, width: 1.3, alpha: 0.85 });
      handCircle(ctx, best.x, best.y, 7.5, 7);
      ctx.restore();
    }

    if (cfg.cornerText && cfg.corner) {
      ctx.save();
      const text = cfg.cornerText.replace('{arrow}', arrows[`${cfg.corner.x}-${cfg.corner.y}`]);
      ctx.font = skin === 'paper' ? `13px ${pal.hand}` : `600 10px ${skin === 'lab' ? pal.mono : pal.font}`;
      const w = ctx.measureText(text).width;
      const x = cfg.corner.x === 'left' ? area.left + 6 : area.right - 6 - w;
      const y = cfg.corner.y === 'top' ? area.top + 14 : area.bottom - 6;
      style(ctx, { color: skin === 'lab' ? pal.accent2 : pal.muted, alpha: skin === 'lab' ? 0.9 : 0.85, glow: skin === 'lab' ? pal.glow : 0 });
      ctx.fillText(text, x, y);
      ctx.restore();
    }

    // Definition boundaries: a metric measured under two extractors must not
    // read as one continuous series.
    for (const cut of cfg.epochBreaks ?? []) {
      const before = pts[cut - 1], after = pts[cut];
      if (!before || !after || before.skip || after.skip) continue;
      const rawX = before.x === after.x ? Math.max(area.left + 2, after.x - 6) : (before.x + after.x) / 2;
      if (!Number.isFinite(rawX) || rawX < area.left || rawX > area.right) continue;
      const x = rawX;
      ctx.save();
      style(ctx, skin === 'lab'
        ? { color: pal.accent2, width: 1, alpha: 0.75, dash: [4, 3], glow: pal.glow }
        : skin === 'paper'
          ? { color: pal.bad, width: 1.2, alpha: 0.7, dash: [4, 3] }
          : { color: pal.muted, width: 1, alpha: 0.7, dash: [3, 3] });
      ctx.beginPath();
      ctx.moveTo(x, area.top);
      ctx.lineTo(x, area.bottom);
      ctx.stroke();
      if (cfg.epochLabel) {
        ctx.font = skin === 'paper' ? `11px ${pal.hand}` : `9px ${skin === 'lab' ? pal.mono : pal.font}`;
        style(ctx, { color: skin === 'paper' ? pal.bad : pal.muted, alpha: 0.9 });
        const width = ctx.measureText(cfg.epochLabel).width;
        ctx.fillText(cfg.epochLabel, Math.min(x + 3, area.right - width), area.top + 10);
      }
      ctx.restore();
    }

    const p = at(cfg.selected);
    if (!p) return;
    ctx.save();
    if (skin === 'lab' || skin === 'market') {
      // Cursor pair spanning the screen, with edge highlight.
      const col = skin === 'market' ? pal.cursor : pal.cursor;
      style(ctx, { color: col, width: 1, alpha: skin === 'market' ? 0.55 : 0.85, dash: [4, 4], glow: skin === 'lab' ? pal.glow : 0, cap: 'butt' });
      ctx.beginPath();
      ctx.moveTo(area.left, p.y); ctx.lineTo(area.right, p.y);
      ctx.moveTo(p.x, area.top); ctx.lineTo(p.x, area.bottom);
      ctx.stroke();
      style(ctx, { color: skin === 'market' ? pal.accent : pal.cursor, width: 1.5, alpha: 1, glow: skin === 'lab' ? pal.glow : 0 });
      ctx.strokeRect(p.x - 6, p.y - 6, 12, 12);
    } else if (skin === 'paper') {
      style(ctx, { color: pal.bad, width: 1.6, alpha: 0.9 });
      handCircle(ctx, p.x, p.y, 10, 31);
    } else {
      style(ctx, { color: pal.accent, width: 6, alpha: 0.22 });
      ctx.beginPath(); ctx.arc(p.x, p.y, 8, 0, Math.PI * 2); ctx.stroke();
      style(ctx, { color: pal.accent, width: 1.5, alpha: 1 });
      ctx.beginPath(); ctx.arc(p.x, p.y, 6, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
  },
};
