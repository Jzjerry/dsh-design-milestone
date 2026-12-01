/**
 * Chart CSS. Each reading style is a complete look, not a tint:
 *   native – the host's own tokens, quiet and compact.
 *   lab    – an oscilloscope: bezel, phosphor CRT screen, channel readouts.
 *   paper  – a notebook: graph paper taped to the page, sticky-note selection.
 * The `--plot-*` properties are read by the canvas overlay, so they must stay
 * plain colours (no color-mix) that a 2D context can parse.
 */
const HAND = `"Segoe Print","Bradley Hand","Chalkboard SE","Comic Neue","Comic Sans MS","Kalam","Caveat",cursive`;
const MONO = 'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace';

export const plotCss = `
.ms-plot{
  --plot-ink:var(--dsw-alias-label-primary,#222);--plot-muted:var(--dsw-alias-label-secondary,#777);--plot-grid:var(--dsw-alias-border-l2,rgba(127,127,127,.2));
  --plot-trace:var(--dsw-alias-label-secondary,#888);--plot-point:var(--dsw-alias-label-secondary,#888);
  --plot-accent:var(--dsw-alias-brand-primary,#4176e6);--plot-accent2:var(--plot-accent);--plot-cursor:var(--plot-accent);
  --plot-good:var(--dsw-alias-state-success-primary,#2f9e63);--plot-bad:var(--dsw-alias-state-error-primary,#c0392b);
  --plot-surface:var(--dsw-alias-bg-layer-1,#fff);--plot-tip-bg:var(--dsw-alias-label-primary,#222);--plot-tip-ink:var(--dsw-alias-bg-base,#fff);
  --plot-hand:${HAND};
  container-type:inline-size;display:grid;gap:9px;min-width:0;overflow-wrap:anywhere;
}
.ms-plot *{box-sizing:border-box}
.ms-plot .ms-faint{color:var(--plot-muted);font-size:11px;margin:0}
.ms-plot .ms-screen{position:relative;display:grid;gap:8px;padding:11px 11px 8px;border:1px solid var(--ms-line);border-radius:10px;background:var(--ms-surface);min-width:0}
.ms-plot .ms-canvas{min-width:0;overflow:hidden;position:relative;height:clamp(190px,60cqw,330px);width:100%;border-radius:4px}
.ms-plot .ms-canvas:focus-visible{outline:2px solid var(--plot-accent);outline-offset:2px}
.ms-plot canvas{display:block;width:100%;height:100%;cursor:grab}
.ms-plot canvas:active{cursor:grabbing}
.ms-plot .ms-beacon{position:absolute;width:14px;height:14px;border-radius:50%;border:2px solid var(--plot-accent);opacity:0;pointer-events:none}
.ms-plot .ms-xname{justify-self:center;color:var(--plot-muted);font-size:10px;margin-top:-4px}

/* Reading strip */
.ms-plot .ms-read{display:grid;gap:4px;min-width:0}
.ms-plot .ms-read-kicker{display:flex;align-items:center;gap:6px;min-width:0;color:var(--plot-muted);font-size:10.5px}
.ms-plot .ms-read-kicker>span:first-child{text-transform:uppercase;letter-spacing:.08em;font-weight:650;font-size:9.5px}
.ms-plot .ms-read-kicker code{font:600 10.5px/1.3 ${MONO};color:var(--plot-ink);border-radius:3px;padding:0 2px}
.ms-plot .ms-read-msg{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--plot-ink)}
.ms-plot .ms-clear{margin-inline-start:auto;flex:0 0 auto;width:20px;height:20px;padding:0;border:1px solid var(--ms-line-strong);border-radius:50%;background:transparent;color:var(--plot-muted);line-height:1;cursor:pointer}
.ms-plot .ms-read-main{display:flex;flex-wrap:wrap;gap:4px 22px;align-items:flex-end}
.ms-plot .ms-meter{display:grid;gap:1px;min-width:0}
.ms-plot .ms-meter-name{display:flex;gap:6px;align-items:baseline;color:var(--plot-muted);font-size:10.5px}
.ms-plot .ms-goal{font-size:9.5px;opacity:.85}
.ms-plot .ms-meter-value{display:flex;flex-wrap:wrap;align-items:baseline;gap:5px}
.ms-plot .ms-meter-value b{font-size:26px;line-height:1.05;font-weight:700;letter-spacing:-.02em;font-variant-numeric:tabular-nums;color:var(--plot-ink)}
.ms-plot .ms-unit{color:var(--plot-muted);font-size:11px}
.ms-plot .ms-delta{display:inline-flex;align-items:baseline;gap:1px;padding:1px 6px;border-radius:999px;font:650 11px/1.4 ${MONO};font-variant-numeric:tabular-nums;color:var(--plot-muted);background:color-mix(in srgb,var(--plot-muted) 12%,transparent)}
.ms-plot .ms-delta i{font-style:normal;font-size:8px;margin-inline-end:2px}
.ms-plot .ms-delta small{font-weight:500;opacity:.75;font-size:9.5px}
.ms-plot .ms-delta[data-tone=good]{color:var(--plot-good);background:color-mix(in srgb,var(--plot-good) 13%,transparent)}
.ms-plot .ms-delta[data-tone=bad]{color:var(--plot-bad);background:color-mix(in srgb,var(--plot-bad) 13%,transparent)}
.ms-plot .ms-read-sub{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:center;color:var(--plot-muted);font-size:11px}
.ms-plot .ms-read-sub b{color:var(--plot-ink);font-weight:650}
.ms-plot .ms-read-sub code{font:10.5px ${MONO}}
.ms-plot .ms-best b{color:var(--plot-accent)}
.ms-plot .ms-isbest{color:var(--plot-accent)!important}
.ms-plot .ms-chip{padding:0 6px;border-radius:4px;font:650 10px/1.6 ${MONO};letter-spacing:.02em;color:var(--plot-muted);border:1px solid currentColor}
.ms-plot .ms-chip[data-tone=bad]{color:var(--plot-bad)}
.ms-plot .ms-chip[data-tone=good]{color:var(--plot-good)}

/* Controls */
.ms-plot .ms-ctrl{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;min-width:0}
.ms-plot .ms-axis{display:flex;align-items:center;gap:5px;min-width:0;flex:1 1 120px}
.ms-plot .ms-axis>span{font-size:10px;font-weight:700;color:var(--plot-muted)}
.ms-plot select{font:inherit;font-size:11px;min-height:26px;max-width:100%;min-width:0;flex:1;padding:3px 6px;border:1px solid var(--ms-line-strong);border-radius:6px;background:var(--ms-base);color:inherit}
.ms-plot .ms-ctrl-end{display:flex;gap:4px;margin-inline-start:auto;align-items:center}
.ms-plot .ms-replay-btn{display:grid;place-items:center;min-width:26px;height:26px;padding:0 7px;border:1px solid var(--ms-line-strong);border-radius:6px;background:transparent;color:var(--plot-muted);font:inherit;font-size:11px;font-weight:700;cursor:pointer}
.ms-plot .ms-replay-btn:hover:not(:disabled),.ms-plot .ms-replay-btn[aria-pressed=true]{color:var(--plot-accent);border-color:var(--plot-accent);background:var(--ms-accent-soft)}
.ms-plot .ms-replay-btn:disabled{opacity:.4;cursor:default}

/* Inline animation replay & export deck */
.ms-plot .ms-anim{display:grid;gap:7px;padding:9px;border:1px solid var(--ms-line);border-radius:10px;background:var(--ms-surface);min-width:0}
.ms-plot .ms-anim-stage{width:100%;border-radius:7px;overflow:hidden;border:1px solid var(--ms-line)}
.ms-plot .ms-anim-canvas{display:block;width:100%;height:auto;cursor:default}
.ms-plot .ms-anim-bar,.ms-plot .ms-anim-export{display:flex;flex-wrap:wrap;align-items:center;gap:6px;font-size:11px}
.ms-plot .ms-anim-bar button,.ms-plot .ms-anim-export button{font:inherit;font-size:11px;font-weight:600;min-height:25px;padding:2px 8px;border:1px solid var(--ms-line-strong);border-radius:6px;background:transparent;color:inherit;cursor:pointer}
.ms-plot .ms-anim-bar button:hover:not(:disabled),.ms-plot .ms-anim-export button:hover:not(:disabled){border-color:var(--plot-accent);background:var(--ms-accent-soft)}
.ms-plot .ms-anim-export .ms-primary{border-color:var(--plot-accent);color:var(--plot-accent)}
.ms-plot .ms-anim-scrub{flex:1 1 90px;min-width:60px;accent-color:var(--plot-accent);cursor:pointer}
.ms-plot .ms-anim-time{font:600 10px/1 ${MONO};color:var(--plot-muted);font-variant-numeric:tabular-nums;white-space:nowrap}
.ms-plot .ms-anim-speed{flex:0 0 auto;min-height:25px;padding:2px 5px}
.ms-plot .ms-anim-size{flex:1 1 110px;min-height:25px}
.ms-plot .ms-anim-btns{display:inline-flex;gap:5px;align-items:center;margin-inline-start:auto}
.ms-plot .ms-anim-prog{font:600 10.5px/1 ${MONO};color:var(--plot-accent)}
.ms-plot .ms-zoom-reset{font:inherit;font-size:10.5px;font-weight:600;padding:2px 8px;border:1px dashed var(--ms-line-strong);border-radius:5px;background:transparent;color:var(--plot-muted);cursor:pointer}
.ms-plot .ms-zoom-reset:disabled{opacity:.45;cursor:default}
.ms-plot .ms-canvas{cursor:crosshair}
.ms-plot .ms-pop{position:relative}
.ms-plot .ms-pop>summary{list-style:none;display:grid;place-items:center;min-width:26px;height:26px;padding:0 6px;border:1px solid var(--ms-line-strong);border-radius:6px;cursor:pointer;color:var(--plot-muted);font-weight:700;user-select:none}
.ms-plot .ms-pop>summary::-webkit-details-marker{display:none}
.ms-plot .ms-pop[open]>summary{color:var(--plot-ink);background:var(--ms-accent-soft)}
.ms-plot .ms-pop-body{position:absolute;z-index:5;right:0;top:calc(100% + 5px);width:min(250px,80vw);display:grid;gap:9px;padding:10px;border:1px solid var(--ms-line-strong);border-radius:8px;background:var(--ms-surface);box-shadow:0 6px 18px var(--ms-shadow);font-size:11px}
.ms-plot .ms-pop-row{display:flex;flex-wrap:wrap;gap:6px}
.ms-plot .ms-pop-col{display:grid;gap:4px}
.ms-plot .ms-check{display:flex;gap:6px;align-items:center;cursor:pointer}
.ms-plot .ms-scale{display:inline-flex;align-items:center;border:1px solid var(--ms-line);border-radius:5px;overflow:hidden}
.ms-plot .ms-scale-axis{padding:2px 6px;font-size:10px;font-weight:700;color:var(--plot-muted);border-inline-end:1px solid var(--ms-line)}
.ms-plot .ms-scale button{border:0;background:transparent;color:var(--plot-muted);font-size:10px;font-weight:600;padding:3px 7px;cursor:pointer}
.ms-plot .ms-scale button[aria-pressed=true]{background:var(--ms-accent-soft);color:var(--plot-ink)}
.ms-plot .ms-scale button:disabled{opacity:.4;cursor:default}
.ms-plot .ms-key{margin:0;padding:0;list-style:none;display:grid;gap:6px}
.ms-plot .ms-key li{display:flex;gap:8px;align-items:center}
.ms-plot .ms-key i{flex:0 0 16px;height:10px;position:relative}
.ms-plot .ms-key i::before{content:'';position:absolute;inset:0;margin:auto}
.ms-plot .ms-key [data-k=dot]::before{width:6px;height:6px;border-radius:50%;background:var(--plot-point)}
.ms-plot .ms-key [data-k=ring]::before{width:7px;height:7px;border-radius:50%;border:1.4px solid var(--plot-point)}
.ms-plot .ms-key [data-k=cross]::before{content:'×';inset:auto;color:var(--plot-bad);font-weight:700;line-height:10px;left:4px}
.ms-plot .ms-key [data-k=accent]::before{width:8px;height:8px;border-radius:50%;background:var(--plot-accent2)}
.ms-plot .ms-key [data-k=line]::before{height:1px;width:16px;background:var(--plot-trace)}
.ms-plot .ms-key [data-k=step]::before{width:14px;height:8px;border:solid var(--plot-accent2);border-width:0 0 1.5px 1.5px;transform:scaleY(-1)}
.ms-plot .ms-key [data-k=frontier-ring]::before{width:9px;height:9px;border-radius:50%;border:1.6px solid var(--plot-bad)}
.ms-plot .ms-key [data-k=tail]::before{height:1.5px;width:16px;background:linear-gradient(90deg,transparent,var(--plot-trace))}
.ms-plot .ms-key [data-k=keys]::before{content:'←→';inset:auto;font-size:9px;color:var(--plot-muted)}
.ms-plot .ms-chips{display:flex;gap:5px;overflow-x:auto;padding-bottom:2px;font-size:10.5px;color:var(--plot-muted)}
.ms-plot .ms-chips button{flex:0 0 auto;padding:2px 9px;border:1px solid var(--ms-line-strong);border-radius:999px;background:transparent;color:inherit;font:inherit;cursor:pointer}
.ms-plot .ms-chips button[aria-pressed=true]{color:var(--plot-ink);border-color:var(--plot-accent);background:var(--ms-accent-soft)}
.ms-plot .ms-chips button i{width:7px;height:7px;border-radius:50%;margin-inline-end:5px;display:inline-block;vertical-align:baseline}
.ms-plot .ms-sessions span{display:inline-flex;gap:4px;align-items:center;white-space:nowrap}
.ms-plot .ms-sessions i{width:8px;height:8px;border-radius:50%}
.ms-plot .ms-coverage{font-size:10px}

/* Selection note */
.ms-plot .ms-note{position:relative;display:grid;gap:7px;padding:10px 11px;border:1px solid var(--ms-line);border-inline-start:3px solid var(--plot-accent);border-radius:8px;background:var(--ms-surface)}
.ms-plot .ms-note-msg{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-weight:600;line-height:1.45}
.ms-plot .ms-note-hyp{display:grid;gap:1px;color:var(--plot-muted)}
.ms-plot .ms-note-hyp small{text-transform:uppercase;letter-spacing:.08em;font-size:9px;font-weight:650}
.ms-plot .ms-note-hyp span{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.ms-plot .ms-note-flags{display:flex;gap:5px;flex-wrap:wrap}
.ms-plot .ms-note-actions{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}
.ms-plot .ms-note-actions button{font:inherit;font-size:11px;font-weight:600;padding:4px 10px;border:1px solid var(--ms-line-strong);border-radius:6px;background:transparent;color:inherit;cursor:pointer}
.ms-plot .ms-note-actions .ms-primary{border-color:var(--plot-accent);color:var(--plot-accent)}

/* ── Signal desk: oscilloscope ─────────────────────────────────────────── */
.ms-plot[data-plot-skin=lab]{
  --plot-ink:#b8ffd6;--plot-muted:#5fae80;--plot-grid:#2a7a52;--plot-trace:#3dff8f;--plot-point:#3dff8f;
  --plot-accent:#ffc53d;--plot-accent2:#ffc53d;--plot-cursor:#eafff3;--plot-good:#3dff8f;--plot-bad:#ff5468;
  --plot-surface:#03130b;--plot-screen:#03130b;--plot-tip-bg:#010805;--plot-tip-ink:#b8ffd6;--plot-glow:7;
  --scope-ch2:#47d7ff;
  font-family:${MONO};padding:9px;border-radius:12px;color:#d7dade;
  background:linear-gradient(180deg,#34383d,#212327 60%,#1b1d20);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.1),inset 0 -1px 0 rgba(0,0,0,.6),0 3px 10px rgba(0,0,0,.35);
}
.ms-plot[data-plot-skin=lab] .ms-screen{
  gap:6px;padding:8px 9px 6px;border:2px solid #0a0b0c;border-radius:7px;color:var(--plot-ink);overflow:hidden;
  background:radial-gradient(120% 90% at 50% 45%,#0a2c1b 0%,#05190f 55%,#020b06 100%);
  box-shadow:inset 0 0 22px rgba(0,0,0,.85),inset 0 0 1px 1px rgba(61,255,143,.18),0 0 0 1px #3a3e43;
}
.ms-plot[data-plot-skin=lab] .ms-screen::after{content:'';position:absolute;inset:0;pointer-events:none;
  background:repeating-linear-gradient(0deg,rgba(0,0,0,.22) 0 1px,transparent 1px 3px),radial-gradient(120% 100% at 50% 50%,transparent 60%,rgba(0,0,0,.45));}
.ms-plot[data-plot-skin=lab] .ms-scope-top{display:flex;gap:4px;font-size:9px;letter-spacing:.08em;color:var(--plot-muted)}
.ms-plot[data-plot-skin=lab] .ms-scope-top span{padding:0 5px;border:1px solid #1f5e3e;border-radius:2px}
.ms-plot[data-plot-skin=lab] .ms-scope-top .ms-run{background:#3dff8f;color:#02170b;border-color:#3dff8f;font-weight:700;box-shadow:0 0 6px rgba(61,255,143,.6)}
.ms-plot[data-plot-skin=lab] .ms-read-kicker,.ms-plot[data-plot-skin=lab] .ms-read-sub{color:var(--plot-muted)}
.ms-plot[data-plot-skin=lab] .ms-read-kicker code{color:#eafff3;background:#0d3a24}
.ms-plot[data-plot-skin=lab] .ms-read-msg{color:#8fd9ae}
.ms-plot[data-plot-skin=lab] .ms-clear{border-color:#2a7a52;color:var(--plot-ink);border-radius:2px}
.ms-plot[data-plot-skin=lab] .ms-read-main{gap:6px}
.ms-plot[data-plot-skin=lab] .ms-meter{flex:1 1 140px;padding:4px 7px;border:1px solid #1f5e3e;border-inline-start:3px solid var(--plot-trace);background:rgba(0,0,0,.35)}
.ms-plot[data-plot-skin=lab] .ms-meter[data-ch="2"]{border-inline-start-color:var(--scope-ch2)}
.ms-plot[data-plot-skin=lab] .ms-meter-name{color:var(--plot-muted);font-size:9.5px;text-transform:uppercase;letter-spacing:.06em}
.ms-plot[data-plot-skin=lab] .ms-meter-name em{font-style:normal;font-weight:800;padding:0 4px;color:#02170b;background:var(--plot-trace)}
.ms-plot[data-plot-skin=lab] .ms-meter[data-ch="2"] .ms-meter-name em{background:var(--scope-ch2)}
.ms-plot[data-plot-skin=lab] .ms-meter-value b{font-size:22px;font-weight:600;letter-spacing:0;color:#d4ffe6;text-shadow:0 0 6px rgba(61,255,143,.75)}
.ms-plot[data-plot-skin=lab] .ms-meter[data-ch="2"] .ms-meter-value b{color:#d9f6ff;text-shadow:0 0 6px rgba(71,215,255,.7)}
.ms-plot[data-plot-skin=lab] .ms-unit{color:var(--plot-muted)}
.ms-plot[data-plot-skin=lab] .ms-delta{border-radius:0;background:transparent;border:1px solid currentColor;text-shadow:0 0 4px currentColor}
.ms-plot[data-plot-skin=lab] .ms-best b,.ms-plot[data-plot-skin=lab] .ms-isbest{color:var(--plot-accent)!important;text-shadow:0 0 5px rgba(255,197,61,.6)}
.ms-plot[data-plot-skin=lab] .ms-read-sub b{color:var(--plot-accent)}
.ms-plot[data-plot-skin=lab] .ms-chip{border-radius:0}
.ms-plot[data-plot-skin=lab] .ms-xname{color:var(--plot-muted);text-transform:uppercase;letter-spacing:.08em;font-size:9px;margin-top:-2px}
.ms-plot[data-plot-skin=lab] .ms-canvas:focus-visible{outline-color:var(--plot-trace)}
.ms-plot[data-plot-skin=lab] .ms-beacon{border-color:var(--plot-cursor);border-radius:0}
.ms-plot[data-plot-skin=lab] .ms-faint{color:var(--plot-muted)}
.ms-plot[data-plot-skin=lab] .ms-ctrl{padding:2px 2px 0}
.ms-plot[data-plot-skin=lab] .ms-axis>span{color:#c9ccd1;font-size:9px;letter-spacing:.12em}
.ms-plot[data-plot-skin=lab] select,.ms-plot[data-plot-skin=lab] .ms-pop>summary,.ms-plot[data-plot-skin=lab] .ms-chips button,.ms-plot[data-plot-skin=lab] .ms-note-actions button,.ms-plot[data-plot-skin=lab] .ms-replay-btn,.ms-plot[data-plot-skin=lab] .ms-anim button{
  font-family:${MONO};font-size:10px;text-transform:uppercase;letter-spacing:.04em;color:#e8eaed;border:1px solid #0c0d0e;border-radius:3px;
  background:linear-gradient(180deg,#4a4f55,#2c2f33);box-shadow:inset 0 1px 0 rgba(255,255,255,.15),0 1px 1px rgba(0,0,0,.5)}
.ms-plot[data-plot-skin=lab] .ms-replay-btn[aria-pressed=true],.ms-plot[data-plot-skin=lab] .ms-anim .ms-primary{color:#3dff8f;border-color:#2a7a52}
.ms-plot[data-plot-skin=lab] .ms-anim{background:#16191d;border:1px solid #2a7a52;border-radius:6px;padding:7px}
.ms-plot[data-plot-skin=lab] .ms-anim-stage{border:2px solid #0a0b0c;border-radius:5px}
.ms-plot[data-plot-skin=lab] .ms-anim-scrub{accent-color:#3dff8f}
.ms-plot[data-plot-skin=lab] .ms-anim-prog{color:#3dff8f}
.ms-plot[data-plot-skin=lab] select option,.ms-plot[data-plot-skin=lab] select optgroup{background:#1f2124;color:#e8eaed;text-transform:none}
.ms-plot[data-plot-skin=lab] .ms-pop>summary{padding:0 8px;font-weight:700}
.ms-plot[data-plot-skin=lab] .ms-pop[open]>summary,.ms-plot[data-plot-skin=lab] .ms-chips button[aria-pressed=true]{background:linear-gradient(180deg,#24272a,#34383d);box-shadow:inset 0 1px 3px rgba(0,0,0,.7);color:#3dff8f}
.ms-plot[data-plot-skin=lab] .ms-pop-body{background:#111315;border:1px solid #3dff8f55;border-radius:3px;color:#cfe9da;box-shadow:0 8px 20px rgba(0,0,0,.6)}
.ms-plot[data-plot-skin=lab] .ms-scale{border-color:#2a7a52;border-radius:0}
.ms-plot[data-plot-skin=lab] .ms-scale button[aria-pressed=true]{background:#0d3a24;color:#3dff8f}
.ms-plot[data-plot-skin=lab] .ms-note{border:1px solid #1f5e3e;border-inline-start:3px solid var(--plot-cursor);border-radius:3px;color:#cfe9da;background:linear-gradient(180deg,#06170e,#03100a)}
.ms-plot[data-plot-skin=lab] .ms-note::before{content:'CURSOR · SAMPLE';font-size:9px;letter-spacing:.14em;color:var(--plot-muted)}
.ms-plot[data-plot-skin=lab] .ms-note-msg{color:#eafff3}
.ms-plot[data-plot-skin=lab] .ms-note-hyp{color:#8fd9ae}
.ms-plot[data-plot-skin=lab] .ms-note-actions .ms-primary{color:#3dff8f}

/* ── Field notes: notebook ─────────────────────────────────────────────── */
.ms-plot[data-plot-skin=paper]{
  --plot-ink:#22306a;--plot-muted:#5d6488;--plot-grid:#a9c4e2;--plot-trace:#1f43b0;--plot-point:#1f43b0;
  --plot-accent:#c7303a;--plot-accent2:#c7303a;--plot-cursor:#c7303a;--plot-highlight:#ffe14d;--plot-good:#1f7a46;--plot-bad:#c7303a;
  --plot-surface:#fffdf5;--plot-tip-bg:#fff6c9;--plot-tip-ink:#22306a;
  gap:12px;color:var(--plot-ink);
}
.ms-plot[data-plot-skin=paper] .ms-screen{
  margin:10px 4px 2px;padding:14px 12px 8px;border:0;border-radius:1px;transform:rotate(-.35deg);
  background-color:#fffef9;
  background-image:linear-gradient(rgba(70,130,190,.28) 1px,transparent 1px),linear-gradient(90deg,rgba(70,130,190,.28) 1px,transparent 1px),
    linear-gradient(rgba(70,130,190,.12) 1px,transparent 1px),linear-gradient(90deg,rgba(70,130,190,.12) 1px,transparent 1px);
  background-size:60px 60px,60px 60px,12px 12px,12px 12px;background-position:-1px -1px;
  box-shadow:0 1px 1px rgba(60,40,0,.12),0 6px 14px -6px rgba(60,40,0,.3);
}
.ms-plot[data-plot-skin=paper] .ms-screen::before,.ms-plot[data-plot-skin=paper] .ms-screen::after{content:'';position:absolute;top:-9px;width:62px;height:19px;
  background:rgba(236,224,180,.78);box-shadow:0 1px 2px rgba(0,0,0,.12);
  -webkit-mask:linear-gradient(90deg,transparent 0 2px,#000 2px calc(100% - 2px),transparent 0);}
.ms-plot[data-plot-skin=paper] .ms-screen::before{left:10px;transform:rotate(-7deg)}
.ms-plot[data-plot-skin=paper] .ms-screen::after{right:10px;transform:rotate(6deg)}
.ms-plot[data-plot-skin=paper] .ms-read-kicker{font-family:${HAND};font-size:12px;color:var(--plot-muted)}
.ms-plot[data-plot-skin=paper] .ms-read-kicker>span:first-child{text-transform:none;letter-spacing:0;font-size:12px;font-weight:400}
.ms-plot[data-plot-skin=paper] .ms-read-kicker code{background:transparent;color:var(--plot-ink);border-bottom:1px solid var(--plot-ink);border-radius:0}
.ms-plot[data-plot-skin=paper] .ms-read-msg{font-family:Georgia,ui-serif,serif;font-style:italic}
.ms-plot[data-plot-skin=paper] .ms-clear{border-color:var(--plot-ink);color:var(--plot-ink);background:#fffef9}
.ms-plot[data-plot-skin=paper] .ms-meter-name{font-family:Georgia,ui-serif,serif;font-style:italic;font-size:11.5px}
.ms-plot[data-plot-skin=paper] .ms-meter-value b{font-family:${HAND};font-weight:700;font-size:30px;letter-spacing:0;color:#1d2c75}
.ms-plot[data-plot-skin=paper] .ms-unit{font-family:Georgia,ui-serif,serif;font-style:italic}
.ms-plot[data-plot-skin=paper] .ms-delta{font-family:${HAND};font-size:13px;font-weight:700;background:transparent;padding:0 2px;border-bottom:2px solid currentColor;border-radius:0}
.ms-plot[data-plot-skin=paper] .ms-delta small{font-size:11px;font-weight:400}
.ms-plot[data-plot-skin=paper] .ms-read-sub{font-family:${HAND};font-size:12.5px}
.ms-plot[data-plot-skin=paper] .ms-best b{color:var(--plot-accent);background:linear-gradient(transparent 55%,rgba(255,225,77,.75) 55%)}
.ms-plot[data-plot-skin=paper] .ms-chip{font-family:${HAND};font-size:12px;border-radius:40% 60% 50% 45%/60% 45% 55% 40%;border-width:1.5px;padding:0 7px}
.ms-plot[data-plot-skin=paper] .ms-xname{font-family:Georgia,ui-serif,serif;font-style:italic;font-size:11px}
.ms-plot[data-plot-skin=paper] .ms-axis>span{font-family:${HAND};font-size:13px;color:var(--plot-ink);font-weight:400}
.ms-plot[data-plot-skin=paper] select,.ms-plot[data-plot-skin=paper] .ms-pop>summary,.ms-plot[data-plot-skin=paper] .ms-chips button,.ms-plot[data-plot-skin=paper] .ms-note-actions button,.ms-plot[data-plot-skin=paper] .ms-replay-btn,.ms-plot[data-plot-skin=paper] .ms-anim button{
  font-family:${HAND};font-size:12.5px;color:var(--plot-ink);background:transparent;border:1.5px solid var(--plot-ink);
  border-radius:255px 15px 225px 15px/15px 225px 15px 255px}
.ms-plot[data-plot-skin=paper] .ms-replay-btn[aria-pressed=true]{background:rgba(255,225,77,.65);color:var(--plot-ink);border-color:var(--plot-ink)}
.ms-plot[data-plot-skin=paper] .ms-anim{background:#fffef9;border:1px solid #d4c7a8;border-radius:2px;box-shadow:0 4px 12px -6px rgba(60,40,0,.3)}
.ms-plot[data-plot-skin=paper] .ms-anim-stage{border:1px solid #d4c7a8;border-radius:2px}
.ms-plot[data-plot-skin=paper] .ms-anim .ms-primary{color:var(--plot-accent);border-color:var(--plot-accent)}
.ms-plot[data-plot-skin=paper] select option{font-family:Georgia,serif}
.ms-plot[data-plot-skin=paper] .ms-pop[open]>summary,.ms-plot[data-plot-skin=paper] .ms-chips button[aria-pressed=true]{background:rgba(255,225,77,.55)}
.ms-plot[data-plot-skin=paper] .ms-pop-body{background:#fffdf5;border:1px solid #d8d0b8;border-radius:2px;color:var(--plot-ink);box-shadow:0 8px 18px -6px rgba(60,40,0,.35);font-family:Georgia,ui-serif,serif}
.ms-plot[data-plot-skin=paper] .ms-note{margin:6px 10px 0 18px;padding:18px 14px 12px;border:0;border-radius:0;transform:rotate(.8deg);color:#3b3413;
  background:linear-gradient(180deg,#fff6a8,#ffef86);box-shadow:0 1px 1px rgba(0,0,0,.08),4px 10px 14px -8px rgba(80,60,0,.45)}
.ms-plot[data-plot-skin=paper] .ms-tape{position:absolute;top:-10px;left:50%;width:70px;height:20px;transform:translateX(-50%) rotate(-3deg);background:rgba(255,255,255,.55);box-shadow:0 1px 2px rgba(0,0,0,.1)}
.ms-plot[data-plot-skin=paper] .ms-note-msg{font-family:${HAND};font-weight:400;font-size:14px;line-height:1.4;color:#26306a}
.ms-plot[data-plot-skin=paper] .ms-note-hyp{color:#5a5124;font-family:Georgia,ui-serif,serif;font-style:italic}
.ms-plot[data-plot-skin=paper] .ms-note-hyp small{font-family:${HAND};font-style:normal;text-transform:none;letter-spacing:0;font-size:12px;color:#8a6d00}
.ms-plot[data-plot-skin=paper] .ms-note-actions button{border-color:#26306a}
.ms-plot[data-plot-skin=paper] .ms-note-actions .ms-primary{color:var(--plot-accent);border-color:var(--plot-accent)}

/* ── Trading desk: candlestick terminal ────────────────────────────────── */
.ms-plot[data-plot-skin=market]{
  --plot-ink:#d1d4dc;--plot-muted:#787b86;--plot-grid:#1e222d;--plot-trace:#5d6577;--plot-point:#d1d4dc;
  --plot-accent:#f0b90b;--plot-accent2:#f0b90b;--plot-cursor:#9598a1;--plot-highlight:#f0b90b;
  --plot-good:#26a69a;--plot-bad:#ef5350;
  --plot-surface:#131722;--plot-screen:#131722;--plot-tip-bg:#1e222d;--plot-tip-ink:#d1d4dc;--plot-glow:0;
  font-family:${MONO};color:var(--plot-ink);gap:8px;
}
.ms-plot[data-plot-skin=market][data-market-palette=cn]{--plot-good:#ef5350;--plot-bad:#26a69a}
.ms-plot[data-plot-skin=market] .ms-screen{
  gap:6px;padding:9px 10px 7px;border:1px solid #2a2e39;border-radius:4px;background:#131722;
  box-shadow:inset 0 1px 0 rgba(255,255,255,.04);
}
.ms-plot[data-plot-skin=market] .ms-market-top{display:flex;align-items:center;gap:5px;flex-wrap:wrap;font-size:9.5px;letter-spacing:.06em;color:var(--plot-muted)}
.ms-plot[data-plot-skin=market] .ms-market-top>span{padding:1px 5px;border:1px solid #2a2e39;border-radius:2px;background:#0b0e11}
.ms-plot[data-plot-skin=market] .ms-mkt-badge{background:var(--plot-accent)!important;color:#0b0e11!important;border-color:var(--plot-accent)!important;font-weight:800}
.ms-plot[data-plot-skin=market] .ms-mkt-pal{
  margin-inline-start:auto;display:inline-flex;align-items:center;gap:4px;padding:1px 7px;border:1px solid #363a45;border-radius:3px;
  background:#1e222d;color:var(--plot-ink);font:650 9.5px/1.4 ${MONO};cursor:pointer;
}
.ms-plot[data-plot-skin=market] .ms-mkt-pal:hover{border-color:var(--plot-accent);color:var(--plot-accent)}
.ms-plot[data-plot-skin=market] .ms-mkt-up,.ms-plot[data-plot-skin=market] .ms-mkt-dn{display:inline-block;width:6px;height:6px;border-radius:1px}
.ms-plot[data-plot-skin=market] .ms-mkt-up{background:var(--plot-good)}
.ms-plot[data-plot-skin=market] .ms-mkt-dn{background:var(--plot-bad)}
.ms-plot[data-plot-skin=market] .ms-read-kicker code{background:#1e222d;color:#f0b90b;padding:1px 5px;border-radius:2px}
.ms-plot[data-plot-skin=market] .ms-meter-value b{font-size:24px;color:#f7f8fa;letter-spacing:-.01em}
.ms-plot[data-plot-skin=market] .ms-delta{border-radius:3px;font-weight:700}
.ms-plot[data-plot-skin=market] .ms-mkt-stat{font-size:10.5px;color:var(--plot-muted)}
.ms-plot[data-plot-skin=market] .ms-mkt-stat b{color:var(--plot-ink);font-weight:650}
.ms-plot[data-plot-skin=market] select,.ms-plot[data-plot-skin=market] .ms-pop>summary,.ms-plot[data-plot-skin=market] .ms-chips button,.ms-plot[data-plot-skin=market] .ms-note-actions button,.ms-plot[data-plot-skin=market] .ms-replay-btn,.ms-plot[data-plot-skin=market] .ms-anim button{
  font-family:${MONO};font-size:10.5px;color:var(--plot-ink);border:1px solid #2a2e39;border-radius:3px;background:#1e222d;
}
.ms-plot[data-plot-skin=market] select option,.ms-plot[data-plot-skin=market] select optgroup{background:#131722;color:#d1d4dc}
.ms-plot[data-plot-skin=market] .ms-pop[open]>summary,.ms-plot[data-plot-skin=market] .ms-replay-btn[aria-pressed=true],.ms-plot[data-plot-skin=market] .ms-chips button[aria-pressed=true]{border-color:var(--plot-accent);color:var(--plot-accent);background:#262b38}
.ms-plot[data-plot-skin=market] .ms-pop-body{background:#1e222d;border:1px solid #363a45;border-radius:4px;color:var(--plot-ink);box-shadow:0 8px 24px rgba(0,0,0,.55)}
.ms-plot[data-plot-skin=market] .ms-anim{background:#131722;border:1px solid #2a2e39;border-radius:4px}
.ms-plot[data-plot-skin=market] .ms-anim-stage{border-color:#2a2e39;border-radius:3px}
.ms-plot[data-plot-skin=market] .ms-anim .ms-primary,.ms-plot[data-plot-skin=market] .ms-note-actions .ms-primary{border-color:var(--plot-accent);color:var(--plot-accent)}
.ms-plot[data-plot-skin=market] .ms-note{background:#131722;border:1px solid #2a2e39;border-inline-start:3px solid var(--plot-accent);border-radius:4px}
`;
