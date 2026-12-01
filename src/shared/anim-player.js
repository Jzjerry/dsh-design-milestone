import { createAnimRuntime } from './anim-runtime.js';
import { renderGifBlob } from './anim-gif.js';
import { buildAnimHtml } from './anim-html.js';

export const EXPORT_SIZES = [
  { id: 'compact', width: 480, height: 300, labelKey: 'plot.sizeCompact' },
  { id: 'card', width: 640, height: 400, labelKey: 'plot.sizeCard' },
  { id: 'wide', width: 960, height: 540, labelKey: 'plot.sizeWide' },
];

const slug = (s) => String(s || 'milestone')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '')
  .slice(0, 32) || 'milestone';

export function exportFilename(scene, ext) {
  const parts = ['milestone', slug(scene?.project), scene?.mode === 'scatter' ? 'tradeoffs' : 'trend', slug(scene?.yTitle), scene?.skin || 'native'];
  return `${parts.filter(Boolean).join('-')}.${ext}`;
}

export function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 1500);
}

const runtime = createAnimRuntime();

export function createAnimPlayer(React) {
  const h = React.createElement;

  return function AnimPlayer({ scene, t, skin, onClose }) {
    const [playing, setPlaying] = React.useState(true);
    const [speed, setSpeed] = React.useState(1);
    const [captions, setCaptions] = React.useState(true);
    const [sizeId, setSizeId] = React.useState('card');
    const [gifState, setGifState] = React.useState(null); // null | { done, total } | { error }

    const canvasRef = React.useRef(null);
    const stageRef = React.useRef(null);
    const scrubRef = React.useRef(null);
    const timeLabelRef = React.useRef(null);
    const abortRef = React.useRef(null);
    const timeMsRef = React.useRef(0);
    const playingRef = React.useRef(playing);
    const speedRef = React.useRef(speed);
    playingRef.current = playing;
    speedRef.current = speed;

    const preset = EXPORT_SIZES.find((s) => s.id === sizeId) || EXPORT_SIZES[1];
    const timeline = React.useMemo(() => runtime.buildTimeline(scene, { captions }), [scene, captions]);

    // Reset playhead cleanly when the plotted series or mode changes.
    const seriesSig = `${scene.mode}|${scene.yTitle}|${scene.xTitle}|${scene.steps?.length || 0}`;
    const prevSeriesRef = React.useRef(seriesSig);
    React.useEffect(() => {
      if (prevSeriesRef.current !== seriesSig) {
        prevSeriesRef.current = seriesSig;
        timeMsRef.current = 0;
        setPlaying(true);
      } else if (timeMsRef.current > timeline.durationMs) {
        timeMsRef.current = 0;
      }
    }, [seriesSig, timeline.durationMs]);

    // Abort any in-flight GIF encoding on unmount.
    React.useEffect(() => () => abortRef.current?.abort(), []);

    const drawAt = React.useCallback((ms) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const box = stageRef.current?.getBoundingClientRect?.();
      const cssW = Math.max(260, Math.round(box?.width || 340));
      const cssH = Math.max(180, Math.round((cssW * preset.height) / preset.width));
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const targetW = Math.round(cssW * dpr);
      const targetH = Math.round(cssH * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      runtime.renderAnimFrame(ctx, scene, timeline, ms, { width: cssW, height: cssH, captions });
      if (scrubRef.current) {
        scrubRef.current.max = String(Math.max(1, timeline.durationMs));
        scrubRef.current.value = String(Math.round(ms));
      }
      if (timeLabelRef.current) {
        timeLabelRef.current.textContent = `${(ms / 1000).toFixed(1)}s / ${(timeline.durationMs / 1000).toFixed(1)}s`;
      }
    }, [scene, timeline, captions, preset.width, preset.height]);

    React.useEffect(() => {
      let raf = 0;
      let lastTs = 0;
      drawAt(timeMsRef.current);
      const loop = (ts) => {
        if (playingRef.current) {
          if (lastTs) {
            timeMsRef.current += (ts - lastTs) * speedRef.current;
            if (timeMsRef.current >= timeline.durationMs) timeMsRef.current = 0;
          }
          lastTs = ts;
          drawAt(timeMsRef.current);
        } else {
          lastTs = 0;
        }
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);

      let ro = null;
      if (typeof ResizeObserver === 'function' && stageRef.current) {
        ro = new ResizeObserver(() => drawAt(timeMsRef.current));
        ro.observe(stageRef.current);
      }
      return () => {
        cancelAnimationFrame(raf);
        ro?.disconnect();
      };
    }, [drawAt, timeline.durationMs]);

    const onScrub = (event) => {
      const next = Number(event.target.value) || 0;
      timeMsRef.current = next;
      setPlaying(false);
      drawAt(next);
    };

    const onRestart = () => {
      timeMsRef.current = 0;
      setPlaying(true);
      drawAt(0);
    };

    const onExportHtml = () => {
      const html = buildAnimHtml(scene, { captions, width: preset.width, height: preset.height });
      triggerDownload(new Blob([html], { type: 'text/html;charset=utf-8' }), exportFilename(scene, 'html'));
    };

    const onExportGif = async () => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setGifState({ done: 0, total: 1 });
      try {
        const blob = await renderGifBlob({
          scene,
          runtime,
          width: preset.width,
          height: preset.height,
          captions,
          signal: ctrl.signal,
          onProgress: (done, total) => setGifState({ done, total }),
        });
        triggerDownload(blob, exportFilename(scene, 'gif'));
        setGifState(null);
      } catch (err) {
        if (err?.name === 'AbortError') setGifState(null);
        else setGifState({ error: String(err?.message || err) });
      } finally {
        if (abortRef.current === ctrl) abortRef.current = null;
      }
    };

    const onKeyDown = (event) => {
      if (event.target && (event.target.tagName === 'INPUT' || event.target.tagName === 'SELECT')) return;
      if (event.code === 'Space') { event.preventDefault(); setPlaying((p) => !p); }
      else if (event.key === 'Escape') { event.preventDefault(); onClose?.(); }
      else if (event.key === 'ArrowRight') {
        event.preventDefault();
        setPlaying(false);
        timeMsRef.current = Math.min(timeline.durationMs, timeMsRef.current + 250);
        drawAt(timeMsRef.current);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        setPlaying(false);
        timeMsRef.current = Math.max(0, timeMsRef.current - 250);
        drawAt(timeMsRef.current);
      }
    };

    const busy = Boolean(gifState && !gifState.error);

    return h('div', { className: 'ms-anim', 'data-anim-skin': skin, tabIndex: -1, onKeyDown, 'aria-label': t('plot.replay') },
      h('div', { className: 'ms-anim-stage', ref: stageRef },
        h('canvas', { ref: canvasRef, className: 'ms-anim-canvas', role: 'img', 'aria-label': `${scene.yTitle} · ${t('plot.replay')}` })),
      h('div', { className: 'ms-anim-bar' },
        h('button', { type: 'button', onClick: () => setPlaying((p) => !p), title: t(playing ? 'plot.pause' : 'plot.play'), 'aria-label': t(playing ? 'plot.pause' : 'plot.play') }, playing ? '⏸' : '▶'),
        h('button', { type: 'button', onClick: onRestart, title: t('plot.restart'), 'aria-label': t('plot.restart') }, '↺'),
        h('input', { type: 'range', ref: scrubRef, className: 'ms-anim-scrub', min: 0, max: Math.max(1, timeline.durationMs), defaultValue: 0, onChange: onScrub, 'aria-label': t('plot.replay') }),
        h('span', { className: 'ms-anim-time', ref: timeLabelRef }, `0.0s / ${(timeline.durationMs / 1000).toFixed(1)}s`),
        h('select', { className: 'ms-anim-speed', value: String(speed), 'aria-label': 'Speed', onChange: (e) => setSpeed(Number(e.target.value) || 1) },
          h('option', { value: '0.5' }, '0.5×'),
          h('option', { value: '1' }, '1×'),
          h('option', { value: '2' }, '2×')),
        h('button', { type: 'button', className: 'ms-anim-close', onClick: onClose, title: t('plot.replayExit'), 'aria-label': t('plot.replayExit') }, '✕')),
      h('div', { className: 'ms-anim-export' },
        h('label', { className: 'ms-check' },
          h('input', { type: 'checkbox', checked: captions, onChange: (e) => setCaptions(e.target.checked) }),
          t('plot.captions')),
        h('select', { className: 'ms-anim-size', value: sizeId, 'aria-label': 'Export size', onChange: (e) => setSizeId(e.target.value) },
          EXPORT_SIZES.map((sz) => h('option', { key: sz.id, value: sz.id }, t(sz.labelKey)))),
        h('span', { className: 'ms-anim-btns' },
          busy
            ? h(React.Fragment, null,
                h('span', { className: 'ms-anim-prog', role: 'status' }, t('plot.encoding', { done: gifState.done, total: gifState.total })),
                h('button', { type: 'button', onClick: () => abortRef.current?.abort() }, t('plot.cancel')))
            : h('button', { type: 'button', className: 'ms-primary', onClick: onExportGif }, t('plot.exportGif')),
          h('button', { type: 'button', disabled: busy, onClick: onExportHtml }, t('plot.exportHtml')))),
      gifState?.error && h('div', { role: 'alert', className: 'ms-faint' }, gifState.error),
    );
  };
}
