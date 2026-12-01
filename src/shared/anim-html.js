import { createAnimRuntime } from './anim-runtime.js';

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Escape sequences that could close an inline `<script>` tag. */
function safeJson(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/**
 * Generate a self-contained, offline interactive `.html` animation player.
 * Embeds the locked `AnimScene` JSON and the zero-dependency `createAnimRuntime`.
 */
export function buildAnimHtml(scene, { captions = true, width = 640, height = 400 } = {}) {
  const title = `${scene.project || 'Milestone'} — ${scene.yTitle || 'Curve'}`;
  const skin = scene.skin || 'native';
  const pal = scene.palette || {};
  const pageBg = skin === 'lab' ? '#101316' : skin === 'paper' ? '#ece4cf' : skin === 'market' ? '#0b0e11' : (pal.base || '#111318');
  const cardBg = skin === 'lab' ? '#1b1e23' : skin === 'paper' ? '#f7f1df' : skin === 'market' ? '#131722' : (pal.surface || '#1b1f27');
  const ink = skin === 'lab' ? '#c8f7dc' : skin === 'paper' ? '#1f2d5a' : skin === 'market' ? '#d1d4dc' : (pal.ink || '#e8ecf2');
  const muted = skin === 'lab' ? '#6ea887' : skin === 'paper' ? '#5c6584' : skin === 'market' ? '#787b86' : (pal.muted || '#8a93a2');
  const accent = skin === 'lab' ? '#3dff8f' : skin === 'paper' ? '#c7303a' : skin === 'market' ? '#f0b90b' : (pal.accent || '#4176e6');
  const line = skin === 'lab' ? '#2a7a52' : skin === 'paper' ? '#c5b799' : skin === 'market' ? '#2a2e39' : (pal.grid || 'rgba(127,127,127,0.28)');
  const labels = scene.labels || {};
  const runtimeSrc = createAnimRuntime.toString();

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
*{box-sizing:border-box}
html,body{margin:0;min-height:100%;background:${escapeHtml(pageBg)};color:${escapeHtml(ink)};font:13px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;display:grid;place-items:center;padding:16px}
.wrap{width:min(100%,${Math.max(360, width + 24)}px);display:grid;gap:10px}
.stage{position:relative;border-radius:10px;overflow:hidden;box-shadow:0 12px 36px rgba(0,0,0,.32)}
canvas{display:block;width:100%;height:auto;aspect-ratio:${width}/${height}}
.tip{position:absolute;pointer-events:none;z-index:4;max-width:260px;padding:7px 9px;border-radius:6px;font-size:11.5px;line-height:1.4;background:rgba(12,15,20,.92);color:#f2f5f9;border:1px solid ${escapeHtml(line)};box-shadow:0 6px 18px rgba(0,0,0,.35);display:none}
.tip b{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;color:${escapeHtml(accent)}}
.tip small{display:block;color:#b4becb;margin-top:2px}
.bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:8px 10px;border-radius:9px;background:${escapeHtml(cardBg)};border:1px solid ${escapeHtml(line)}}
.bar button,.bar select{font:inherit;font-size:12px;color:inherit;background:transparent;border:1px solid ${escapeHtml(line)};border-radius:6px;padding:4px 10px;cursor:pointer}
.bar button:hover,.bar select:hover{border-color:${escapeHtml(accent)}}
.bar input[type=range]{flex:1 1 140px;accent-color:${escapeHtml(accent)};cursor:pointer}
.bar label{display:inline-flex;align-items:center;gap:5px;font-size:12px;color:${escapeHtml(muted)};cursor:pointer}
.bar .time{font:600 11px/1 ui-monospace,SFMono-Regular,Menlo,monospace;color:${escapeHtml(muted)};min-width:68px;text-align:end;font-variant-numeric:tabular-nums}
</style>
</head>
<body>
<main class="wrap">
  <div class="stage">
    <canvas id="c" width="${width}" height="${height}" aria-label="${escapeHtml(title)}"></canvas>
    <div id="tip" class="tip" role="tooltip"></div>
  </div>
  <div class="bar">
    <button type="button" id="play">${escapeHtml(labels.pause || 'Pause')}</button>
    <button type="button" id="restart" title="${escapeHtml(labels.restart || 'Restart')}">↺</button>
    <input type="range" id="scrub" min="0" max="1000" value="0" aria-label="Timeline">
    <span class="time" id="time">0.0s</span>
    <select id="speed" aria-label="Speed">
      <option value="0.5">0.5×</option>
      <option value="1" selected>1×</option>
      <option value="2">2×</option>
    </select>
    <label><input type="checkbox" id="caps"${captions ? ' checked' : ''}>${escapeHtml(labels.captions || 'Captions')}</label>
  </div>
</main>
<script>
(function(){
  const SCENE = ${safeJson(scene)};
  const W = ${Number(width)};
  const H = ${Number(height)};
  const runtime = (${runtimeSrc})();
  const canvas = document.getElementById('c');
  const ctx = canvas.getContext('2d');
  const tip = document.getElementById('tip');
  const playBtn = document.getElementById('play');
  const restartBtn = document.getElementById('restart');
  const scrub = document.getElementById('scrub');
  const timeEl = document.getElementById('time');
  const speedEl = document.getElementById('speed');
  const capsEl = document.getElementById('caps');

  let showCaps = ${Boolean(captions)};
  let timeline = runtime.buildTimeline(SCENE, { captions: showCaps });
  let playing = true;
  let speed = 1;
  let curMs = 0;
  let lastTs = 0;

  function resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resize();

  function draw() {
    runtime.renderAnimFrame(ctx, SCENE, timeline, curMs, { width: W, height: H, captions: showCaps });
    scrub.max = String(Math.max(1, timeline.durationMs));
    scrub.value = String(Math.round(curMs));
    timeEl.textContent = (curMs / 1000).toFixed(1) + 's / ' + (timeline.durationMs / 1000).toFixed(1) + 's';
    playBtn.textContent = playing ? ${safeJson(labels.pause || 'Pause')} : ${safeJson(labels.play || 'Play')};
  }

  function tick(ts) {
    if (playing) {
      if (lastTs) {
        curMs += (ts - lastTs) * speed;
        if (curMs >= timeline.durationMs) curMs = 0;
      }
      lastTs = ts;
      draw();
    } else {
      lastTs = 0;
    }
    requestAnimationFrame(tick);
  }

  playBtn.addEventListener('click', function() { playing = !playing; lastTs = 0; draw(); });
  restartBtn.addEventListener('click', function() { curMs = 0; playing = true; lastTs = 0; draw(); });
  scrub.addEventListener('input', function() { playing = false; curMs = Number(scrub.value); draw(); });
  speedEl.addEventListener('change', function() { speed = Number(speedEl.value) || 1; });
  capsEl.addEventListener('change', function() {
    const frac = timeline.durationMs ? curMs / timeline.durationMs : 0;
    showCaps = capsEl.checked;
    timeline = runtime.buildTimeline(SCENE, { captions: showCaps });
    curMs = frac * timeline.durationMs;
    draw();
  });

  window.addEventListener('keydown', function(e) {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
    if (e.code === 'Space') { e.preventDefault(); playing = !playing; lastTs = 0; draw(); }
    else if (e.key === 'ArrowRight') { playing = false; curMs = Math.min(timeline.durationMs, curMs + 250); draw(); }
    else if (e.key === 'ArrowLeft') { playing = false; curMs = Math.max(0, curMs - 250); draw(); }
  });

  canvas.addEventListener('mousemove', function(e) {
    const rect = canvas.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / (rect.width || 1)) * W;
    const py = ((e.clientY - rect.top) / (rect.height || 1)) * H;
    const sample = runtime.sampleTimeline(timeline, curMs);
    const hit = runtime.hitTestPoint(SCENE, W, H, px, py, sample.step, showCaps);
    if (!hit) { tip.style.display = 'none'; return; }
    const st = hit.step;
    tip.textContent = '';
    const b = document.createElement('b');
    b.textContent = st.hash + ' · ' + st.yText + (SCENE.yUnit ? ' ' + SCENE.yUnit : '');
    tip.appendChild(b);
    if (SCENE.mode === 'scatter') {
      const xs = document.createElement('small');
      xs.textContent = (SCENE.xTitle || 'X') + ': ' + st.xText + (SCENE.xUnit ? ' ' + SCENE.xUnit : '');
      tip.appendChild(xs);
    }
    if (st.message) {
      const m = document.createElement('small');
      m.textContent = st.message;
      tip.appendChild(m);
    }
    tip.style.display = 'block';
    const leftPct = Math.min(72, Math.max(4, (hit.x / W) * 100));
    const topPct = Math.max(6, (hit.y / H) * 100 - 16);
    tip.style.left = leftPct + '%';
    tip.style.top = topPct + '%';
  });
  canvas.addEventListener('mouseleave', function() { tip.style.display = 'none'; });

  draw();
  requestAnimationFrame(tick);
})();
</script>
</body>
</html>`;
}
