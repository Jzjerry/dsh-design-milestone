/**
 * Self-contained Canvas 2D animation runtime.
 *
 * IMPORTANT: `createAnimRuntime` must reference ZERO module-level imports or
 * outer closure variables so `createAnimRuntime.toString()` can be serialized
 * directly into standalone exported `.html` files even after minification.
 */
export function createAnimRuntime() {
  const HAND = '"Segoe Print","Bradley Hand","Chalkboard SE","Comic Neue","Comic Sans MS","Kalam","Caveat",cursive';
  const MONO = 'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace';
  const SANS = '-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif';
  const TONE_ARROW = { good: '▲', bad: '▼', flat: '■', neutral: '◆', none: '' };
  const CORNER_ARROW = { 'left-top': '↖', 'right-top': '↗', 'left-bottom': '↙', 'right-bottom': '↘' };

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function noise(seed) {
    const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
    return s - Math.floor(s);
  }

  function parseRgb(color) {
    if (!color || typeof color !== 'string') return null;
    const c = color.trim();
    if (c[0] === '#') {
      const hex = c.length === 4 ? c[1] + c[1] + c[2] + c[2] + c[3] + c[3] : c.slice(1, 7);
      if (hex.length !== 6) return null;
      const n = parseInt(hex, 16);
      if (!Number.isFinite(n)) return null;
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
    }
    const m = c.match(/rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)(?:\s*,\s*([0-9.]+))?\s*\)/);
    if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
    return null;
  }

  function alphaColor(color, a) {
    const rgb = parseRgb(color);
    if (!rgb) return color || '#888888';
    return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${Number((rgb[3] * a).toFixed(3))})`;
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

  function roundRectPath(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }

  function drawSegment(ctx, ax, ay, bx, by, skin, seed) {
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    if (skin !== 'paper') {
      ctx.lineTo(bx, by);
    } else {
      const len = Math.hypot(bx - ax, by - ay);
      const subs = Math.min(64, Math.max(1, Math.round(len / 9)));
      const nx = -(by - ay) / (len || 1);
      const ny = (bx - ax) / (len || 1);
      let k = seed;
      for (let s = 1; s <= subs; s++) {
        const f = s / subs;
        const j = s === subs ? 0 : (noise(k++) - 0.5) * 1.5;
        ctx.lineTo(ax + (bx - ax) * f + nx * j, ay + (by - ay) * f + ny * j);
      }
    }
    ctx.stroke();
  }

  function handCircle(ctx, x, y, r, seed, progress) {
    const frac = clamp(progress === undefined ? 1 : progress, 0, 1);
    if (frac <= 0) return;
    const total = 28;
    const count = Math.max(2, Math.round(total * frac));
    ctx.beginPath();
    for (let i = 0; i <= count; i++) {
      const a = -0.6 + (i / total) * Math.PI * 2 * 1.15;
      const rr = r + (noise(seed + i) - 0.5) * 2.1 + i * 0.05;
      const px = x + Math.cos(a) * rr;
      const py = y + Math.sin(a) * rr * 0.86;
      if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
    }
    ctx.stroke();
  }

  function truncate(ctx, text, maxW) {
    if (!text) return '';
    if (ctx.measureText(text).width <= maxW) return text;
    let lo = 0, hi = text.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (ctx.measureText(`${text.slice(0, mid)}…`).width <= maxW) lo = mid;
      else hi = mid - 1;
    }
    return lo > 0 ? `${text.slice(0, lo)}…` : '';
  }

  function resolveTheme(scene) {
    const p = scene.palette || {};
    if (scene.skin === 'lab') {
      return {
        outer: '#1b1e23', outer2: '#13161a', bezel: '#2b3036', screen: '#04160d', screenCenter: '#0a2d1b',
        grid: '#2a7a52', ink: '#c4ffdd', muted: '#5fae80', trace: '#3dff8f', point: '#3dff8f',
        accent: '#ffc53d', accent2: '#ffc53d', ch2: '#47d7ff', cursor: '#eafff3',
        good: '#3dff8f', bad: '#ff5468', highlight: '#ffc53d', glow: 7,
        font: MONO, mono: MONO, hand: MONO,
      };
    }
    if (scene.skin === 'paper') {
      return {
        outer: '#f7f1df', outer2: '#efe6cc', bezel: '#cfc4a8', screen: '#fffef9', screenCenter: '#fffef9',
        grid: '#9dbce0', ink: '#1f2d5a', muted: '#5c6584', trace: '#1f43b0', point: '#1f43b0',
        accent: '#c7303a', accent2: '#c7303a', ch2: '#1f43b0', cursor: '#c7303a',
        good: '#1f7a46', bad: '#c7303a', highlight: '#ffe14d', glow: 0,
        font: 'Georgia,ui-serif,serif', mono: MONO, hand: HAND,
      };
    }
    if (scene.skin === 'market') {
      const cn = scene.marketPalette === 'cn';
      return {
        outer: '#0b0e11', outer2: '#0b0e11', bezel: '#2a2e39', screen: '#131722', screenCenter: '#131722',
        grid: '#1e222d', ink: '#d1d4dc', muted: '#787b86', trace: '#5d6577', point: '#d1d4dc',
        accent: '#f0b90b', accent2: '#f0b90b', ch2: '#f0b90b', cursor: '#9598a1',
        good: cn ? '#ef5350' : '#26a69a', bad: cn ? '#26a69a' : '#ef5350', highlight: '#f0b90b', glow: 0,
        font: MONO, mono: MONO, hand: MONO,
      };
    }
    const base = p.base || p.surface || '#ffffff';
    const surface = p.surface || base;
    return {
      outer: base, outer2: base, bezel: p.grid || 'rgba(127,127,127,0.22)', screen: surface, screenCenter: surface,
      grid: p.grid || 'rgba(127,127,127,0.2)', ink: p.ink || '#1e232e', muted: p.muted || '#6e7787',
      trace: p.trace || p.muted || '#7d8594', point: p.point || p.muted || '#7d8594',
      accent: p.accent || '#4176e6', accent2: p.accent2 || p.accent || '#4176e6', ch2: p.accent || '#4176e6',
      cursor: p.cursor || p.accent || '#4176e6', good: p.good || '#2f9e63', bad: p.bad || '#c0392b',
      highlight: p.highlight || '#ffe14d', glow: 0,
      font: p.font || SANS, mono: MONO, hand: SANS,
    };
  }

  function layoutFor(scene, width, height, captions) {
    const s = clamp(width / 600, 0.72, 1.25);
    const padX = Math.round((scene.skin === 'paper' ? 28 : 14) * s);
    const padR = Math.round(14 * s);
    const padTop = Math.round(12 * s);
    const padBot = Math.round(12 * s);
    const hudH = Math.round((captions ? 78 : 60) * s);
    const axisL = Math.round(44 * s);
    const axisR = Math.round(16 * s);
    const axisB = Math.round(28 * s);
    const innerTop = padTop + hudH;
    const area = {
      left: padX + axisL,
      top: innerTop + Math.round(10 * s),
      right: width - padR - axisR,
      bottom: height - padBot - axisB,
    };
    area.w = Math.max(40, area.right - area.left);
    area.h = Math.max(40, area.bottom - area.top);
    return { s, padX, padR, padTop, padBot, hudH, area };
  }

  /** Build piecewise schedule: intro → (travel + optional hold) × N → finale. */
  function buildTimeline(scene, opts = {}) {
    const steps = scene.steps || [];
    const captions = opts.captions !== false;
    const n = steps.length;
    const introMs = 260;
    const finaleMs = 1800;
    if (n === 0) return { segments: [], durationMs: introMs + finaleMs, introMs, finaleMs, captions };

    // Keep total duration punchy (~4–9s) whether 4 commits or 60 commits.
    const travelMs = n <= 10 ? 240 : n <= 24 ? 170 : n <= 40 ? 115 : 80;
    const holdBase = captions ? 680 : 340;
    let breakCount = 0;
    for (let i = 0; i < n; i++) if (steps[i].isBreakthrough) breakCount++;
    const holdMs = breakCount > 8 ? Math.max(260, Math.round((holdBase * 8) / breakCount)) : holdBase;

    const segments = [{ type: 'intro', step: 0, start: 0, end: introMs }];
    let cursor = introMs;
    for (let i = 0; i < n; i++) {
      if (i > 0) {
        segments.push({ type: 'travel', step: i, start: cursor, end: cursor + travelMs });
        cursor += travelMs;
      }
      if (steps[i].isBreakthrough) {
        segments.push({ type: 'hold', step: i, start: cursor, end: cursor + holdMs });
        cursor += holdMs;
      }
    }
    segments.push({ type: 'finale', step: n - 1, start: cursor, end: cursor + finaleMs });
    cursor += finaleMs;
    return { segments, durationMs: cursor, introMs, finaleMs, captions };
  }

  function sampleTimeline(timeline, rawMs) {
    const dur = Math.max(1, timeline.durationMs || 1);
    const t = clamp(rawMs, 0, dur);
    const segs = timeline.segments || [];
    if (!segs.length) return { phase: 'finale', step: 0, segProgress: 1, pulse: 0, timeMs: t, progress: 1 };
    let seg = segs[segs.length - 1];
    for (let i = 0; i < segs.length; i++) {
      if (t <= segs[i].end || i === segs.length - 1) { seg = segs[i]; break; }
    }
    const span = Math.max(1, seg.end - seg.start);
    const u = clamp((t - seg.start) / span, 0, 1);
    const ease = 1 - (1 - u) * (1 - u);
    return {
      phase: seg.type,
      step: seg.step,
      segProgress: seg.type === 'travel' ? ease : 1,
      pulse: seg.type === 'hold' || seg.type === 'finale' ? u : 0,
      timeMs: t,
      progress: t / dur,
    };
  }

  function drawBackground(ctx, scene, pal, L, width, height, sample) {
    const { s, padX, padR, padTop, padBot, area } = L;
    ctx.save();
    if (scene.skin === 'lab') {
      const bg = ctx.createLinearGradient(0, 0, 0, height);
      bg.addColorStop(0, '#2a2e34');
      bg.addColorStop(0.55, '#1d2025');
      bg.addColorStop(1, '#14161a');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      // Recessed CRT glass frame
      const gx = padX - 4, gy = padTop - 4, gw = width - padX - padR + 8, gh = height - padTop - padBot + 4;
      roundRectPath(ctx, gx, gy, gw, gh, 8 * s);
      const rg = ctx.createRadialGradient(width * 0.5, height * 0.45, width * 0.05, width * 0.5, height * 0.5, width * 0.72);
      rg.addColorStop(0, pal.screenCenter);
      rg.addColorStop(0.6, '#04170d');
      rg.addColorStop(1, '#020a05');
      ctx.fillStyle = rg;
      ctx.fill();
      style(ctx, { color: '#0b0c0e', width: 2, alpha: 1 });
      ctx.stroke();

      // 10×8 CRT graticule
      const cols = 10, rows = 8;
      style(ctx, { color: pal.grid, width: 1, alpha: 0.5, dash: [1, 3], cap: 'butt' });
      ctx.beginPath();
      for (let i = 1; i < cols; i++) {
        const x = Math.round(area.left + (area.w * i) / cols) + 0.5;
        ctx.moveTo(x, area.top); ctx.lineTo(x, area.bottom);
      }
      for (let i = 1; i < rows; i++) {
        const y = Math.round(area.top + (area.h * i) / rows) + 0.5;
        ctx.moveTo(area.left, y); ctx.lineTo(area.right, y);
      }
      ctx.stroke();

      // Centre axis ticks
      style(ctx, { color: pal.grid, width: 1, alpha: 0.75, cap: 'butt' });
      const cx = Math.round(area.left + area.w / 2) + 0.5;
      const cy = Math.round(area.top + area.h / 2) + 0.5;
      ctx.beginPath();
      for (let i = 1; i < cols * 5; i++) {
        const x = area.left + (area.w * i) / (cols * 5);
        ctx.moveTo(x, cy - 2); ctx.lineTo(x, cy + 2);
      }
      for (let i = 1; i < rows * 5; i++) {
        const y = area.top + (area.h * i) / (rows * 5);
        ctx.moveTo(cx - 2, y); ctx.lineTo(cx + 2, y);
      }
      ctx.stroke();
      style(ctx, { color: pal.grid, width: 1, alpha: 0.85, cap: 'butt' });
      ctx.strokeRect(area.left + 0.5, area.top + 0.5, area.w - 1, area.h - 1);
    } else if (scene.skin === 'paper') {
      // Warm cream notebook page
      ctx.fillStyle = pal.outer;
      ctx.fillRect(0, 0, width, height);

      // Horizontal college ruling
      const ruleGap = Math.round(22 * s);
      style(ctx, { color: '#5c8ac4', width: 1, alpha: 0.2, cap: 'butt' });
      ctx.beginPath();
      for (let y = ruleGap; y < height; y += ruleGap) {
        ctx.moveTo(0, y + 0.5); ctx.lineTo(width, y + 0.5);
      }
      ctx.stroke();

      // Double red left margin rule + binder punch holes
      const mx = Math.round(20 * s);
      style(ctx, { color: '#c7303a', width: 1, alpha: 0.42, cap: 'butt' });
      ctx.beginPath();
      ctx.moveTo(mx + 0.5, 0); ctx.lineTo(mx + 0.5, height);
      ctx.moveTo(mx + 3.5, 0); ctx.lineTo(mx + 3.5, height);
      ctx.stroke();
      for (const py of [height * 0.16, height * 0.5, height * 0.84]) {
        ctx.fillStyle = 'rgba(90,72,46,0.22)';
        ctx.beginPath(); ctx.arc(mx * 0.45, py, 4.2 * s, 0, Math.PI * 2); ctx.fill();
      }

      // Taped graph-paper plot sheet
      const sx = area.left - 34 * s, sy = area.top - 10 * s;
      const sw = area.w + 46 * s, sh = area.h + 32 * s;
      ctx.save();
      ctx.fillStyle = 'rgba(60,40,0,0.12)';
      ctx.fillRect(sx + 2, sy + 3, sw, sh);
      ctx.fillStyle = pal.screen;
      ctx.fillRect(sx, sy, sw, sh);
      // Fine + major graph grid inside sheet
      const minor = Math.max(10, Math.round(12 * s));
      style(ctx, { color: '#4682be', width: 1, alpha: 0.12, cap: 'butt' });
      ctx.beginPath();
      for (let x = sx + minor; x < sx + sw; x += minor) { ctx.moveTo(x + 0.5, sy); ctx.lineTo(x + 0.5, sy + sh); }
      for (let y = sy + minor; y < sy + sh; y += minor) { ctx.moveTo(sx, y + 0.5); ctx.lineTo(sx + sw, y + 0.5); }
      ctx.stroke();
      const major = minor * 5;
      style(ctx, { color: '#4682be', width: 1, alpha: 0.25, cap: 'butt' });
      ctx.beginPath();
      for (let x = sx + major; x < sx + sw; x += major) { ctx.moveTo(x + 0.5, sy); ctx.lineTo(x + 0.5, sy + sh); }
      for (let y = sy + major; y < sy + sh; y += major) { ctx.moveTo(sx, y + 0.5); ctx.lineTo(sx + sw, y + 0.5); }
      ctx.stroke();
      // Masking tape strips at top corners
      for (const [tx, rot] of [[sx + 18 * s, -0.14], [sx + sw - 54 * s, 0.12]]) {
        ctx.save();
        ctx.translate(tx + 18 * s, sy);
        ctx.rotate(rot);
        ctx.fillStyle = 'rgba(236,224,180,0.82)';
        ctx.fillRect(-20 * s, -6 * s, 40 * s, 12 * s);
        ctx.restore();
      }
      ctx.restore();
    } else if (scene.skin === 'market') {
      // Obsidian trading terminal frame
      ctx.fillStyle = pal.outer;
      ctx.fillRect(0, 0, width, height);
      roundRectPath(ctx, padX - 4, padTop - 4, width - padX - padR + 8, height - padTop - padBot + 4, 4 * s);
      ctx.fillStyle = pal.screen;
      ctx.fill();
      style(ctx, { color: pal.bezel, width: 1, alpha: 1 });
      ctx.stroke();

      // Subtle terminal grid
      style(ctx, { color: pal.grid, width: 1, alpha: 0.85, cap: 'butt' });
      ctx.beginPath();
      for (let i = 1; i < 6; i++) {
        const x = Math.round(area.left + (area.w * i) / 6) + 0.5;
        ctx.moveTo(x, area.top); ctx.lineTo(x, area.bottom);
      }
      for (const tick of scene.yTicks || []) {
        const y = Math.round(area.bottom - tick.pos * area.h) + 0.5;
        ctx.moveTo(area.left, y); ctx.lineTo(area.right, y);
      }
      ctx.stroke();
    } else {
      // Brief (native)
      ctx.fillStyle = pal.outer;
      ctx.fillRect(0, 0, width, height);
      roundRectPath(ctx, padX - 4, padTop - 4, width - padX - padR + 8, height - padTop - padBot + 4, 10 * s);
      ctx.fillStyle = pal.screen;
      ctx.fill();
      style(ctx, { color: pal.bezel, width: 1, alpha: 1 });
      ctx.stroke();

      // Subtle horizontal gridlines
      style(ctx, { color: pal.grid, width: 1, alpha: 0.85, cap: 'butt' });
      ctx.beginPath();
      for (const tick of scene.yTicks || []) {
        const y = Math.round(area.bottom - tick.pos * area.h) + 0.5;
        ctx.moveTo(area.left, y); ctx.lineTo(area.right, y);
      }
      ctx.stroke();
    }

    // Axes & tick labels
    const tickSize = Math.round((scene.skin === 'paper' ? 11 : 9.5) * s);
    ctx.font = `${tickSize}px ${scene.skin === 'paper' ? pal.hand : pal.mono}`;
    style(ctx, { color: pal.muted, alpha: 0.92 });
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const tick of scene.yTicks || []) {
      const y = area.bottom - tick.pos * area.h;
      ctx.fillText(tick.text, area.left - 6 * s, y);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const tick of scene.xTicks || []) {
      const x = area.left + tick.pos * area.w;
      ctx.fillText(tick.text, clamp(x, area.left + 16 * s, area.right - 16 * s), area.bottom + 5 * s);
    }
    if (scene.skin !== 'lab') {
      style(ctx, { color: scene.skin === 'paper' ? pal.ink : pal.grid, width: 1, alpha: scene.skin === 'paper' ? 0.7 : 0.9, cap: 'butt' });
      ctx.beginPath();
      ctx.moveTo(area.left, area.top); ctx.lineTo(area.left, area.bottom); ctx.lineTo(area.right, area.bottom);
      ctx.stroke();
    }
    if (scene.xTitle) {
      ctx.font = `${scene.skin === 'paper' ? 'italic ' : ''}${Math.round(9.5 * s)}px ${scene.skin === 'lab' ? pal.mono : pal.font}`;
      style(ctx, { color: pal.muted, alpha: 0.85 });
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(scene.xTitle, area.left + area.w / 2, height - Math.round(5 * s));
    }

    // Subtle scanline glass pass in lab mode (drawn lightly over background)
    if (scene.skin === 'lab' && sample) {
      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      for (let y = padTop; y < height - padBot; y += 3) {
        ctx.fillRect(padX, y, width - padX - padR, 1);
      }
    }
    ctx.restore();
  }

  function drawHud(ctx, scene, pal, L, width, sample, captions) {
    const { s, padX, padR, padTop } = L;
    const steps = scene.steps || [];
    const curIdx = clamp(sample.step, 0, Math.max(0, steps.length - 1));
    const cur = steps[curIdx];
    const rightX = width - padR - 4 * s;
    const leftX = padX + 4 * s;
    const isFinale = sample.phase === 'finale';

    ctx.save();
    // Row 1: Kicker / project / mode / progress counter
    const kickY = padTop + Math.round(11 * s);
    let kx = leftX;
    if (scene.skin === 'lab' || scene.skin === 'market') {
      const badge = scene.skin === 'market' ? (isFinale ? 'CLOSE' : 'MKT') : (isFinale ? 'HOLD' : 'PLAY');
      ctx.font = `700 ${Math.round(9 * s)}px ${pal.mono}`;
      const bw = ctx.measureText(badge).width + 10 * s;
      const badgeCol = scene.skin === 'market' ? pal.accent : (isFinale ? pal.accent : pal.trace);
      style(ctx, { color: badgeCol, alpha: 1, glow: scene.skin === 'lab' ? 5 : 0 });
      ctx.fillRect(kx, kickY - 7 * s, bw, 13 * s);
      style(ctx, { color: '#0b0e11', alpha: 1 });
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(badge, kx + 5 * s, kickY);
      kx += bw + 6 * s;
    }
    ctx.font = `650 ${Math.round((scene.skin === 'paper' ? 12 : 10.5) * s)}px ${scene.skin === 'paper' ? pal.hand : scene.skin === 'lab' ? pal.mono : pal.font}`;
    style(ctx, { color: pal.muted, alpha: 0.95 });
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    const counterText = `${curIdx + 1}/${steps.length}`;
    const hashText = cur ? cur.hash : '';
    const rightMeta = `${hashText}  ·  ${counterText}`;
    ctx.textAlign = 'right';
    ctx.font = `600 ${Math.round(10 * s)}px ${pal.mono}`;
    const metaW = ctx.measureText(rightMeta).width;
    style(ctx, { color: pal.ink, alpha: 0.9 });
    ctx.fillText(rightMeta, rightX, kickY);

    ctx.textAlign = 'left';
    ctx.font = `650 ${Math.round((scene.skin === 'paper' ? 12.5 : 10.5) * s)}px ${scene.skin === 'paper' ? pal.hand : scene.skin === 'lab' ? pal.mono : pal.font}`;
    style(ctx, { color: pal.muted, alpha: 0.95 });
    const titleStr = `${scene.project} · ${scene.yTitle}${scene.mode === 'scatter' && scene.xTitle ? ` × ${scene.xTitle}` : ''}`;
    ctx.fillText(truncate(ctx, titleStr, Math.max(40, rightX - kx - metaW - 10 * s)), kx, kickY);

    // Row 2: Live odometer reading + Δ + best-so-far
    const valY = padTop + Math.round(37 * s);
    let vx = leftX;
    if (cur) {
      if (scene.skin === 'lab') {
        ctx.font = `800 ${Math.round(8.5 * s)}px ${pal.mono}`;
        style(ctx, { color: pal.trace, alpha: 1 });
        ctx.fillRect(vx, valY - 9 * s, 24 * s, 12 * s);
        style(ctx, { color: '#02170b', alpha: 1 });
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('CH1', vx + 12 * s, valY - 3 * s);
        vx += 29 * s;
      }
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      ctx.font = `700 ${Math.round((scene.skin === 'paper' ? 25 : 22) * s)}px ${scene.skin === 'paper' ? pal.hand : scene.skin === 'lab' ? pal.mono : pal.font}`;
      style(ctx, { color: scene.skin === 'lab' ? '#d8ffe8' : pal.ink, alpha: 1, glow: scene.skin === 'lab' ? 6 : 0 });
      ctx.fillText(cur.yText, vx, valY + 4 * s);
      vx += ctx.measureText(cur.yText).width + 5 * s;

      if (scene.yUnit) {
        ctx.font = `${scene.skin === 'paper' ? 'italic ' : ''}${Math.round(10.5 * s)}px ${pal.font}`;
        style(ctx, { color: pal.muted, alpha: 0.95 });
        ctx.fillText(scene.yUnit, vx, valY + 3 * s);
        vx += ctx.measureText(scene.yUnit).width + 8 * s;
      }

      if (scene.mode === 'scatter') {
        const xStr = `× ${cur.xText}${scene.xUnit ? ` ${scene.xUnit}` : ''}`;
        ctx.font = `600 ${Math.round(12 * s)}px ${scene.skin === 'lab' ? pal.mono : pal.font}`;
        style(ctx, { color: scene.skin === 'lab' ? pal.ch2 : pal.muted, alpha: 0.95, glow: scene.skin === 'lab' ? 4 : 0 });
        ctx.fillText(xStr, vx, valY + 3 * s);
        vx += ctx.measureText(xStr).width + 8 * s;
      }

      if (cur.deltaText && cur.deltaTone !== 'none') {
        const dCol = cur.deltaTone === 'good' ? pal.good : cur.deltaTone === 'bad' ? pal.bad : pal.muted;
        const pctPart = scene.skin === 'market' && cur.pctText ? ` (${cur.pctText})` : '';
        const dStr = `${TONE_ARROW[cur.deltaTone] || ''} ${cur.deltaText}${pctPart}`.trim();
        ctx.font = `650 ${Math.round(10.5 * s)}px ${scene.skin === 'paper' ? pal.hand : pal.mono}`;
        const dw = ctx.measureText(dStr).width + 10 * s;
        if (vx + dw < rightX - 60 * s) {
          if (scene.skin === 'native' || scene.skin === 'market') {
            roundRectPath(ctx, vx, valY - 10 * s, dw, 16 * s, (scene.skin === 'market' ? 3 : 8) * s);
            ctx.fillStyle = alphaColor(dCol, 0.16);
            ctx.fill();
          } else if (scene.skin === 'lab') {
            style(ctx, { color: dCol, width: 1, alpha: 0.9 });
            ctx.strokeRect(vx, valY - 10 * s, dw, 16 * s);
          }
          style(ctx, { color: dCol, alpha: 1, glow: scene.skin === 'lab' ? 4 : 0 });
          ctx.fillText(dStr, vx + 5 * s, valY + 2 * s);
        }
      }

      // Right-aligned running best or frontier count
      ctx.textAlign = 'right';
      ctx.font = `650 ${Math.round((scene.skin === 'paper' ? 12 : 10.5) * s)}px ${scene.skin === 'paper' ? pal.hand : pal.mono}`;
      let rightBadge = '';
      if (scene.mode === 'scatter') {
        if (cur.frontierSteps && cur.frontierSteps.length) {
          rightBadge = (scene.labels.frontierCount || '{count} on 2D frontier').replace('{count}', String(cur.frontierSteps.length));
        }
      } else if (cur.runningBestText) {
        rightBadge = `${scene.labels.best || 'best '}${cur.runningBestText}`;
      }
      if (rightBadge) {
        const bw = ctx.measureText(rightBadge).width;
        if (scene.skin === 'paper') {
          style(ctx, { color: pal.highlight, alpha: 0.65 });
          ctx.fillRect(rightX - bw - 3, valY - 4 * s, bw + 6, 9 * s);
        }
        style(ctx, { color: pal.accent2, alpha: 1, glow: scene.skin === 'lab' ? 5 : 0 });
        ctx.fillText(rightBadge, rightX, valY + 3 * s);
      }
    }

    // Row 3: Caption strip (commit message / breakthrough / finale summary)
    if (captions && cur) {
      const capY = padTop + Math.round(61 * s);
      let text = '';
      let highlight = false;
      if (isFinale && scene.summary) {
        const sum = scene.summary;
        if (scene.mode === 'scatter') {
          text = `★ ${sum.total} ${scene.labels.runs || 'runs'} · ${(scene.labels.frontierCount || '{count} on 2D frontier').replace('{count}', String(sum.frontierCount))}`;
        } else {
          const dPart = sum.netDeltaText ? ` (${sum.netDeltaText})` : '';
          text = `★ ${sum.startText} → ${sum.bestText}${dPart}  @ ${sum.bestHash}`;
        }
        highlight = true;
      } else if (cur.message) {
        text = `${cur.isBreakthrough ? '★ ' : ''}${cur.hash} · ${cur.message}`;
        highlight = Boolean(cur.isBreakthrough);
      } else if (cur.isBreakthrough) {
        text = `★ ${cur.hash} · ${scene.labels.breakthrough || 'New best'} (${cur.yText})`;
        highlight = true;
      }
      if (text) {
        const maxW = rightX - leftX;
        ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.font = `${highlight ? '650 ' : ''}${Math.round((scene.skin === 'paper' ? 12 : 10.5) * s)}px ${scene.skin === 'paper' ? pal.hand : scene.skin === 'lab' ? pal.mono : pal.font}`;
        const clipped = truncate(ctx, text, maxW - 10 * s);
        const tw = ctx.measureText(clipped).width;
        if (highlight) {
          if (scene.skin === 'paper') {
            style(ctx, { color: pal.highlight, alpha: 0.6 });
            ctx.fillRect(leftX - 2, capY - 5 * s, tw + 8, 12 * s);
          } else if (scene.skin === 'lab') {
            style(ctx, { color: pal.accent, alpha: 0.16 });
            ctx.fillRect(leftX - 2, capY - 8 * s, tw + 10, 16 * s);
          } else {
            roundRectPath(ctx, leftX - 2, capY - 8 * s, tw + 10, 16 * s, 4 * s);
            ctx.fillStyle = alphaColor(pal.accent, 0.12);
            ctx.fill();
          }
        }
        style(ctx, {
          color: highlight ? (scene.skin === 'paper' ? pal.ink : pal.accent2) : pal.muted,
          alpha: 0.96,
          glow: highlight && scene.skin === 'lab' ? 5 : 0,
        });
        ctx.fillText(clipped, leftX + (highlight ? 3 : 0), capY);
      }
    }
    ctx.restore();
  }

  function renderAnimFrame(ctx, scene, timeline, timeMs, opts = {}) {
    const width = opts.width || 640;
    const height = opts.height || 400;
    const captions = opts.captions !== undefined ? opts.captions : timeline.captions !== false;
    const pal = resolveTheme(scene);
    const L = layoutFor(scene, width, height, captions);
    const { s, area } = L;
    const sample = sampleTimeline(timeline, timeMs);
    const steps = scene.steps || [];

    drawBackground(ctx, scene, pal, L, width, height, sample);
    drawHud(ctx, scene, pal, L, width, sample, captions);

    if (!steps.length) return;

    const pxOf = (st) => ({ x: area.left + st.nx * area.w, y: area.bottom - st.ny * area.h });
    const pts = steps.map(pxOf);
    const cur = clamp(sample.step, 0, steps.length - 1);
    const inTravel = sample.phase === 'travel' && cur > 0;
    const revealedEnd = inTravel ? cur - 1 : cur;

    // Interpolated live head position
    let head = pts[cur];
    if (inTravel) {
      // In DAG commit mode, interpolate from the primary parent when available.
      let fromIdx = cur - 1;
      if (scene.edges && scene.edges.length) {
        for (let i = 0; i < scene.edges.length; i++) {
          if (scene.edges[i].to === cur) { fromIdx = scene.edges[i].from; break; }
        }
      }
      const a = pts[fromIdx], b = pts[cur];
      head = { x: a.x + (b.x - a.x) * sample.segProgress, y: a.y + (b.y - a.y) * sample.segProgress };
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(area.left - 12, area.top - 12, area.w + 24, area.h + 24);
    ctx.clip();

    // 1 · Epoch definition breaks revealed so far
    for (const ep of scene.epochs || []) {
      if (ep.atStep > cur) continue;
      const ex = area.left + ep.nx * area.w;
      style(ctx, {
        color: scene.skin === 'lab' ? pal.accent2 : scene.skin === 'paper' ? pal.bad : pal.muted,
        width: 1, alpha: 0.7, dash: [4, 3], glow: scene.skin === 'lab' ? 4 : 0,
      });
      ctx.beginPath(); ctx.moveTo(ex, area.top); ctx.lineTo(ex, area.bottom); ctx.stroke();
      if (scene.epochLabel) {
        ctx.font = `${Math.round(9 * s)}px ${scene.skin === 'paper' ? pal.hand : pal.mono}`;
        style(ctx, { color: scene.skin === 'paper' ? pal.bad : pal.muted, alpha: 0.9 });
        ctx.textAlign = 'left'; ctx.textBaseline = 'top';
        ctx.fillText(scene.epochLabel, Math.min(ex + 3, area.right - 70 * s), area.top + 3);
      }
    }

    // 2 · Measured path / candlesticks / DAG edges / scatter comet tail
    const isMarketLine = scene.skin === 'market' && scene.mode === 'line';
    let marketLiveY = pts[cur].y;
    let marketLiveCol = pal.good;
    if (isMarketLine) {
      const cw = clamp(Math.round((area.w / Math.max(5, steps.length)) * 0.6), Math.round(4 * s), Math.round(16 * s));
      const half = cw / 2;
      const volMaxH = area.h * 0.18;
      const toneCol = (tone) => (tone === 'good' ? pal.good : tone === 'bad' ? pal.bad : pal.muted);

      // Optional bottom volume histogram
      if (scene.showVolume) {
        const lim = inTravel ? cur : revealedEnd;
        for (let i = 0; i <= lim; i++) {
          const st = steps[i];
          if (!(st.vol > 0)) continue;
          const growth = inTravel && i === cur ? sample.segProgress : 1;
          const vh = Math.max(2, st.vol * volMaxH * growth);
          const col = st.stale ? pal.muted : toneCol(st.candleTone);
          style(ctx, { color: col, alpha: st.stale ? 0.14 : 0.28 });
          ctx.fillRect(pts[i].x - half, area.bottom - vh, cw, vh);
        }
      }

      // Draw completed + live growing candlestick bars
      const lim = inTravel ? cur : revealedEnd;
      for (let i = 0; i <= lim; i++) {
        const st = steps[i];
        const p = pts[i];
        const yOpen = st.openNy !== null && st.openNy !== undefined ? area.bottom - st.openNy * area.h : p.y;
        const yCloseFull = p.y;
        const isLive = inTravel && i === cur;
        const yClose = isLive ? yOpen + (yCloseFull - yOpen) * sample.segProgress : yCloseFull;
        const yHighFull = st.highNy !== null && st.highNy !== undefined ? area.bottom - st.highNy * area.h : Math.min(yOpen, yCloseFull);
        const yLowFull = st.lowNy !== null && st.lowNy !== undefined ? area.bottom - st.lowNy * area.h : Math.max(yOpen, yCloseFull);
        const yHigh = isLive ? Math.min(yOpen, yClose, yOpen + (yHighFull - yOpen) * sample.segProgress) : yHighFull;
        const yLow = isLive ? Math.max(yOpen, yClose, yOpen + (yLowFull - yOpen) * sample.segProgress) : yLowFull;
        const col = st.stale ? pal.muted : toneCol(st.candleTone);
        const alpha = st.stale ? 0.42 : 0.95;
        if (i === lim) { marketLiveY = yClose; marketLiveCol = col; }

        const x = Math.round(p.x) + 0.5;
        style(ctx, { color: col, width: 1.2 * s, alpha, cap: 'butt' });
        ctx.beginPath(); ctx.moveTo(x, yHigh); ctx.lineTo(x, yLow); ctx.stroke();

        const top = Math.min(yOpen, yClose);
        const bodyH = Math.abs(yClose - yOpen);
        if (bodyH < 1.5) {
          style(ctx, { color: col, width: 1.8 * s, alpha, cap: 'butt' });
          ctx.beginPath(); ctx.moveTo(p.x - half, yClose); ctx.lineTo(p.x + half, yClose); ctx.stroke();
        } else if (st.kind === 'tainted') {
          style(ctx, { color: pal.screen, alpha: 1 });
          ctx.fillRect(p.x - half, top, cw, bodyH);
          style(ctx, { color: col, width: 1.4 * s, alpha, cap: 'butt' });
          ctx.strokeRect(p.x - half + 0.5, top + 0.5, Math.max(1, cw - 1), Math.max(1, bodyH - 1));
        } else {
          style(ctx, { color: col, alpha });
          ctx.fillRect(p.x - half, top, cw, bodyH);
        }

        if (st.kind === 'fail' && !isLive) {
          style(ctx, { color: pal.bad, width: 1.8 * s, alpha: 1 });
          const r = 4.2 * s;
          ctx.beginPath();
          ctx.moveTo(p.x - r, yClose - r); ctx.lineTo(p.x + r, yClose + r);
          ctx.moveTo(p.x + r, yClose - r); ctx.lineTo(p.x - r, yClose + r);
          ctx.stroke();
        }
      }

      // Optional MA5 golden moving-average ribbon
      if (scene.showMa) {
        let prevMa = null;
        style(ctx, { color: pal.accent, width: 1.4 * s, alpha: 0.92 });
        for (let i = 0; i <= revealedEnd; i++) {
          const mv = steps[i].maNy;
          if (mv === null || mv === undefined) { prevMa = null; continue; }
          const curMa = { x: pts[i].x, y: area.bottom - mv * area.h };
          if (prevMa) drawSegment(ctx, prevMa.x, prevMa.y, curMa.x, curMa.y, 'native', i);
          prevMa = curMa;
        }
      }

      // Horizontal dashed Last Price line + right-edge live price tag
      style(ctx, { color: marketLiveCol, width: 1, alpha: 0.65, dash: [3, 3], cap: 'butt' });
      ctx.beginPath(); ctx.moveTo(area.left, marketLiveY); ctx.lineTo(area.right, marketLiveY); ctx.stroke();
      const priceText = steps[cur]?.yText || '';
      if (priceText) {
        ctx.font = `700 ${Math.round(9.5 * s)}px ${pal.mono}`;
        const pw = ctx.measureText(priceText).width + 10 * s;
        const ph = 15 * s;
        const px = area.right - pw;
        const py = clamp(marketLiveY - ph / 2, area.top, area.bottom - ph);
        style(ctx, { color: marketLiveCol, alpha: 0.95 });
        ctx.fillRect(px, py, pw, ph);
        style(ctx, { color: '#0b0e11', alpha: 1 });
        ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.fillText(priceText, px + 5 * s, py + ph / 2);
      }
    } else if (scene.mode === 'line' && scene.edges && scene.edges.length) {
      for (const edge of scene.edges) {
        if (edge.to > cur) continue;
        const a = pts[edge.from];
        const isLive = inTravel && edge.to === cur;
        const b = isLive
          ? { x: a.x + (pts[edge.to].x - a.x) * sample.segProgress, y: a.y + (pts[edge.to].y - a.y) * sample.segProgress }
          : pts[edge.to];
        style(ctx, {
          color: edge.color || pal.trace,
          width: (scene.skin === 'paper' ? 1.7 : 1.5) * s,
          alpha: scene.skin === 'lab' ? 0.92 : 0.8,
          dash: edge.dashed ? [4, 3] : null,
          glow: scene.skin === 'lab' ? pal.glow : 0,
        });
        drawSegment(ctx, a.x, a.y, b.x, b.y, scene.skin, edge.from * 17 + edge.to);
      }
    } else if (scene.mode === 'line' || scene.showPath) {
      const lineAlpha = scene.skin === 'lab' ? (scene.mode === 'line' ? 0.95 : 0.5)
        : scene.skin === 'paper' ? 0.85 : (scene.mode === 'line' ? 0.55 : 0.35);
      style(ctx, {
        color: pal.trace,
        width: (scene.skin === 'lab' ? 1.6 : scene.skin === 'paper' ? 1.45 : 1.2) * s,
        alpha: lineAlpha,
        glow: scene.skin === 'lab' ? pal.glow : 0,
      });
      for (let i = 1; i <= revealedEnd; i++) {
        drawSegment(ctx, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y, scene.skin, i * 13);
      }
      if (inTravel) {
        drawSegment(ctx, pts[cur - 1].x, pts[cur - 1].y, head.x, head.y, scene.skin, cur * 13);
      }
    } else if (scene.mode === 'scatter') {
      // Comet tail behind the moving head (last 4 steps)
      const tailStart = Math.max(0, revealedEnd - 4);
      const tailPts = [];
      for (let i = tailStart; i <= revealedEnd; i++) tailPts.push(pts[i]);
      if (inTravel) tailPts.push(head);
      for (let k = 1; k < tailPts.length; k++) {
        const fade = 0.16 + (0.62 * k) / Math.max(1, tailPts.length - 1);
        style(ctx, {
          color: pal.trace,
          width: 1.4 * s,
          alpha: fade,
          dash: scene.skin === 'paper' ? [3, 3] : null,
          glow: scene.skin === 'lab' ? pal.glow : 0,
        });
        drawSegment(ctx, tailPts[k - 1].x, tailPts[k - 1].y, tailPts[k].x, tailPts[k].y, scene.skin, k * 7);
      }
    }

    // 3 · Growing best-so-far step envelope (Trend)
    if (scene.showBest && revealedEnd >= 0) {
      const env = [];
      for (let i = 0; i <= revealedEnd; i++) {
        const bny = steps[i].runningBestNy;
        if (bny === null || bny === undefined) continue;
        const py = area.bottom - bny * area.h;
        if (env.length) env.push({ x: pts[i].x, y: env[env.length - 1].y });
        env.push({ x: pts[i].x, y: py });
      }
      if (inTravel && env.length) {
        env.push({ x: head.x, y: env[env.length - 1].y });
      }
      if (env.length > 1) {
        style(ctx, {
          color: scene.skin === 'native' ? pal.accent : pal.accent2,
          width: 1.6 * s,
          alpha: 0.92,
          dash: scene.skin === 'paper' ? [5, 3] : null,
          glow: scene.skin === 'lab' ? pal.glow : 0,
        });
        for (let k = 1; k < env.length; k++) {
          drawSegment(ctx, env[k - 1].x, env[k - 1].y, env[k].x, env[k].y, scene.skin, 100 + k);
        }
      }
    }

    // 4 · Dynamic 2D Pareto frontier rings (Trade-offs)
    const activeFrontier = new Set(
      scene.showFrontier && steps[revealedEnd] ? (steps[revealedEnd].frontierSteps || []) : [],
    );
    if (scene.showFrontier && activeFrontier.size) {
      for (const fi of activeFrontier) {
        const fp = pts[fi];
        if (!fp) continue;
        const ringR = (scene.skin === 'paper' ? 8 : 7.5) * s;
        style(ctx, { color: scene.skin === 'market' ? pal.accent : pal.bad, width: 1.7 * s, alpha: 0.92, glow: scene.skin === 'lab' ? 6 : 0 });
        if (scene.skin === 'paper') {
          const isNew = fi === cur && sample.phase === 'hold';
          handCircle(ctx, fp.x, fp.y, ringR, fi * 19 + 5, isNew ? clamp(sample.pulse * 1.4, 0.15, 1) : 1);
        } else {
          ctx.beginPath(); ctx.arc(fp.x, fp.y, ringR, 0, Math.PI * 2); ctx.stroke();
        }
      }
    }

    // 5 · Revealed data points (candlesticks replace dots in market Trend mode)
    const activeBestStep = steps[revealedEnd] ? steps[revealedEnd].bestStepSoFar : -1;
    if (!isMarketLine) {
      for (let i = 0; i <= revealedEnd; i++) {
        const st = steps[i];
        const p = pts[i];
        const isWinner = i === activeBestStep || activeFrontier.has(i);
        const persistence = scene.skin === 'lab' && revealedEnd > 0 ? 0.35 + 0.65 * (i / revealedEnd) : 1;
        const baseAlpha = persistence * (st.stale ? 0.42 : 1) * (scene.mode === 'scatter' && !isWinner && scene.skin === 'native' ? 0.65 : 1);
        const col = st.stale ? pal.muted
          : st.sessionColor ? st.sessionColor
            : st.kind === 'fail' ? pal.bad
              : isWinner ? (scene.skin === 'native' ? pal.accent : pal.accent2) : pal.point;
        const r = (isWinner ? 4 : i === revealedEnd ? 3.8 : st.kind === 'fail' ? 4 : 2.9) * s;

        if (st.kind === 'fail') {
          style(ctx, { color: col, width: 1.8 * s, alpha: baseAlpha, glow: scene.skin === 'lab' ? 5 : 0 });
          ctx.beginPath();
          ctx.moveTo(p.x - r, p.y - r); ctx.lineTo(p.x + r, p.y + r);
          ctx.moveTo(p.x + r, p.y - r); ctx.lineTo(p.x - r, p.y + r);
          ctx.stroke();
        } else if (st.kind === 'tainted') {
          style(ctx, { color: col, width: 1.5 * s, alpha: baseAlpha, glow: scene.skin === 'lab' ? 4 : 0 });
          ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.stroke();
        } else {
          style(ctx, { color: col, alpha: baseAlpha, glow: scene.skin === 'lab' ? (isWinner ? 8 : 5) : 0 });
          ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
        }
      }
    }

    // 6 · Signature live-head effect & breakthrough pulse
    if (sample.phase === 'travel' && !isMarketLine) {
      if (scene.skin === 'lab') {
        // Phosphor electron beam head
        style(ctx, { color: pal.trace, alpha: 0.35, glow: 14 });
        ctx.beginPath(); ctx.arc(head.x, head.y, 7 * s, 0, Math.PI * 2); ctx.fill();
        style(ctx, { color: '#eafff3', alpha: 1, glow: 10 });
        ctx.beginPath(); ctx.arc(head.x, head.y, 2.8 * s, 0, Math.PI * 2); ctx.fill();
      } else if (scene.skin === 'paper') {
        // Fountain-pen nib ink bead
        style(ctx, { color: pal.ink, alpha: 0.95 });
        ctx.beginPath(); ctx.arc(head.x, head.y, 3.2 * s, 0, Math.PI * 2); ctx.fill();
      } else {
        style(ctx, { color: pal.accent, alpha: 0.25 });
        ctx.beginPath(); ctx.arc(head.x, head.y, 6.5 * s, 0, Math.PI * 2); ctx.fill();
        style(ctx, { color: pal.accent, alpha: 1 });
        ctx.beginPath(); ctx.arc(head.x, head.y, 3.2 * s, 0, Math.PI * 2); ctx.fill();
      }
    } else if (sample.phase === 'hold') {
      const hp = pts[cur];
      const u = sample.pulse;
      if (scene.skin === 'lab' || scene.skin === 'market') {
        // Full-screen oscilloscope / terminal cursor lock + expanding reticle
        style(ctx, { color: pal.cursor, width: 1, alpha: 0.7 * (1 - u * 0.35), dash: [5, 4], glow: scene.skin === 'lab' ? 5 : 0, cap: 'butt' });
        ctx.beginPath();
        ctx.moveTo(area.left, hp.y); ctx.lineTo(area.right, hp.y);
        ctx.moveTo(hp.x, area.top); ctx.lineTo(hp.x, area.bottom);
        ctx.stroke();
        const box = (6 + u * 5) * s;
        style(ctx, { color: pal.accent, width: 1.6, alpha: 1 - u * 0.4, glow: scene.skin === 'lab' ? 8 : 0 });
        ctx.strokeRect(hp.x - box, hp.y - box, box * 2, box * 2);
      } else if (scene.skin === 'paper') {
        // Progressively hand-sketch a red circle around the breakthrough
        style(ctx, { color: pal.accent, width: 1.7 * s, alpha: 0.92 });
        handCircle(ctx, hp.x, hp.y, 9.5 * s, cur * 29 + 7, clamp(u * 1.6, 0.1, 1));
      } else {
        // Expanding clean accent ripple
        const rr = (5 + u * 16) * s;
        style(ctx, { color: pal.accent, width: 2 * s, alpha: Math.max(0, 0.85 * (1 - u)) });
        ctx.beginPath(); ctx.arc(hp.x, hp.y, rr, 0, Math.PI * 2); ctx.stroke();
      }
    }

    // 7 · Finale winner ring & label
    if (sample.phase === 'finale') {
      const winIdx = scene.mode === 'line' && activeBestStep >= 0 ? activeBestStep : steps.length - 1;
      const wp = pts[winIdx];
      if (wp) {
        if (scene.skin === 'paper') {
          style(ctx, { color: pal.accent, width: 1.7 * s, alpha: 0.92 });
          handCircle(ctx, wp.x, wp.y, 9 * s, 77, clamp(sample.pulse * 4, 0.25, 1));
        } else if (scene.skin === 'lab') {
          style(ctx, { color: pal.accent, width: 1.5, alpha: 0.9, glow: 7 });
          ctx.strokeRect(wp.x - 7 * s, wp.y - 7 * s, 14 * s, 14 * s);
        } else {
          style(ctx, { color: pal.accent, width: 2 * s, alpha: 0.9 });
          ctx.beginPath(); ctx.arc(wp.x, wp.y, 7.5 * s, 0, Math.PI * 2); ctx.stroke();
        }
        // Compact direct label next to winner
        const lbl = scene.mode === 'scatter' ? steps[winIdx].hash : `${scene.labels.best || 'best '}${steps[winIdx].yText}`;
        ctx.font = `650 ${Math.round((scene.skin === 'paper' ? 12 : 10) * s)}px ${scene.skin === 'paper' ? pal.hand : pal.mono}`;
        const lw = ctx.measureText(lbl).width;
        const lx = wp.x + 11 * s + lw < area.right ? wp.x + 11 * s : wp.x - 11 * s - lw;
        const ly = wp.y - 10 * s > area.top + 8 ? wp.y - 10 * s : wp.y + 14 * s;
        if (scene.skin === 'paper') {
          style(ctx, { color: pal.highlight, alpha: 0.65 });
          ctx.fillRect(lx - 2, ly - 5 * s, lw + 4, 10 * s);
        }
        style(ctx, { color: scene.skin === 'paper' ? pal.ink : pal.accent2, alpha: 1, glow: scene.skin === 'lab' ? 5 : 0 });
        ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.fillText(lbl, lx, ly);
      }
    }

    // 8 · Ideal corner glyph (scatter)
    if (scene.corner && scene.cornerText) {
      const text = scene.cornerText.replace('{arrow}', CORNER_ARROW[`${scene.corner.x}-${scene.corner.y}`] || '');
      ctx.font = `600 ${Math.round((scene.skin === 'paper' ? 12 : 10) * s)}px ${scene.skin === 'paper' ? pal.hand : scene.skin === 'lab' ? pal.mono : pal.font}`;
      const w = ctx.measureText(text).width;
      const x = scene.corner.x === 'left' ? area.left + 6 * s : area.right - 6 * s - w;
      const y = scene.corner.y === 'top' ? area.top + 12 * s : area.bottom - 8 * s;
      style(ctx, { color: scene.skin === 'lab' ? pal.accent2 : pal.muted, alpha: 0.88, glow: scene.skin === 'lab' ? 5 : 0 });
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(text, x, y);
    }
    ctx.restore();

    // Bottom playback progress bar (2.5px)
    const barY = height - 3;
    ctx.save();
    ctx.fillStyle = alphaColor(pal.muted, 0.2);
    ctx.fillRect(0, barY, width, 3);
    style(ctx, { color: scene.skin === 'lab' ? pal.trace : pal.accent, alpha: 0.9, glow: scene.skin === 'lab' ? 5 : 0 });
    ctx.fillRect(0, barY, width * sample.progress, 3);
    ctx.restore();
  }

  /** Locate nearest revealed step for hover tooltips in exported HTML. */
  function hitTestPoint(scene, width, height, px, py, maxStep, captions) {
    const L = layoutFor(scene, width, height, captions !== false);
    const { area } = L;
    const steps = scene.steps || [];
    const limit = clamp(maxStep === undefined ? steps.length - 1 : maxStep, 0, steps.length - 1);
    let best = -1, bestDist = 18;
    for (let i = 0; i <= limit; i++) {
      const sx = area.left + steps[i].nx * area.w;
      const sy = area.bottom - steps[i].ny * area.h;
      const d = Math.hypot(px - sx, py - sy);
      if (d < bestDist) { bestDist = d; best = i; }
    }
    if (best < 0) return null;
    return {
      index: best,
      step: steps[best],
      x: area.left + steps[best].nx * area.w,
      y: area.bottom - steps[best].ny * area.h,
    };
  }

  return { buildTimeline, sampleTimeline, renderAnimFrame, hitTestPoint };
}
