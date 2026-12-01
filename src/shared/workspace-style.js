const HAND = `"Segoe Print","Bradley Hand","Chalkboard SE","Comic Neue","Comic Sans MS","Kalam","Caveat",cursive`;
const MONO = 'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace';

export const workspaceCss = `
.ms-workspace {
  --ms-ink:var(--dsw-alias-label-primary,#1e232e); --ms-muted:var(--dsw-alias-label-secondary,#6e7787);
  --ms-accent:var(--dsw-alias-brand-primary-new-colorprimary-new-color,var(--dsw-alias-brand-primary,#4176e6));
  --ms-surface:var(--dsw-alias-bg-layer-1,#fff); --ms-raised:var(--dsw-alias-bg-layer-2,#f5f7fa);
  --ms-line:var(--dsw-alias-border-l1,rgba(127,127,127,.18)); --ms-line-strong:var(--dsw-alias-border-l2,rgba(127,127,127,.28));
  --ms-base:var(--dsw-alias-bg-base,#fff);
  --ms-tint:color-mix(in srgb,var(--ms-base) 92%,var(--ms-accent));
  --ms-accent-soft:color-mix(in srgb,var(--ms-surface) 86%,var(--ms-accent));
  --ms-shadow:rgba(0,0,0,.12);
  position:relative;height:100%;min-height:0;box-sizing:border-box;display:flex;flex-direction:column;gap:8px;padding:10px 12px;
  overflow:auto;color:var(--ms-ink);background:var(--ms-base);font:inherit;font-size:12px;line-height:1.45;accent-color:var(--ms-accent);
}
.ms-workspace *{box-sizing:border-box}.ms-workspace [hidden]{display:none!important}.ms-workspace :focus-visible{outline:2px solid var(--ms-accent);outline-offset:2px}
.ms-workspace button{cursor:pointer}.ms-workspace button:disabled{cursor:default;opacity:.5}.ms-workspace button,.ms-workspace select{font:inherit;color:inherit}

/* Compact 1-row header */
.ms-workspace .ms-top{display:flex;align-items:center;gap:8px;min-width:0;padding-bottom:7px;border-bottom:1px solid var(--ms-line)}
.ms-workspace .ms-mark{display:grid;place-items:center;flex:0 0 24px;width:24px;height:24px;border:1px solid color-mix(in srgb,var(--ms-line-strong) 65%,var(--ms-accent));border-radius:6px;background:var(--ms-accent-soft);font:700 14px/1 ${MONO};color:var(--ms-accent)}
.ms-workspace .ms-byline{flex:1;min-width:0}
.ms-workspace .ms-edition{display:block;color:var(--ms-accent);font:700 9px/1.2 ${MONO};letter-spacing:.1em;text-transform:uppercase}
.ms-workspace .ms-byline strong{display:block;font-size:13.5px;font-weight:650;line-height:1.25;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ms-workspace .ms-actions{display:flex;align-items:center;gap:4px;flex-shrink:0}
.ms-workspace .ms-live{padding:2px 6px;border-radius:999px;font:700 10px/1.3 ${MONO};color:var(--dsw-alias-state-success-primary,#2f9e63);background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#2f9e63) 14%,transparent)}
.ms-workspace[data-motion=light] .ms-live,.ms-workspace[data-motion=vivid] .ms-live{animation:msPulse 1.8s ease-in-out infinite}
@keyframes msPulse{50%{opacity:.45}}
.ms-workspace .ms-scope{display:inline-flex;border:1px solid var(--ms-line-strong);border-radius:6px;padding:1px;background:var(--ms-surface)}
.ms-workspace .ms-scope button{border:0;border-radius:4px;background:transparent;color:var(--ms-muted);font-size:10.5px;font-weight:600;padding:2px 7px;line-height:1.4}
.ms-workspace .ms-scope button[aria-pressed=true]{background:var(--ms-accent-soft);color:var(--ms-accent)}
.ms-workspace .ms-info{position:relative}
.ms-workspace .ms-info>summary,.ms-workspace .ms-gear{list-style:none;display:grid;place-items:center;width:25px;height:25px;padding:0;border:1px solid var(--ms-line-strong);border-radius:6px;background:var(--ms-surface);color:var(--ms-muted);font-size:12.5px;line-height:1;user-select:none;cursor:pointer}
.ms-workspace .ms-info>summary::-webkit-details-marker{display:none}
.ms-workspace .ms-info[data-warn]>summary{position:relative;color:var(--dsw-alias-state-warn-primary,#d9822b);border-color:currentColor}
.ms-workspace .ms-info[open]>summary,.ms-workspace .ms-gear[aria-expanded=true],.ms-workspace .ms-info>summary:hover,.ms-workspace .ms-gear:hover{color:var(--ms-ink);border-color:var(--ms-accent);background:var(--ms-accent-soft)}
.ms-workspace .ms-info-pop{position:absolute;z-index:8;right:0;top:calc(100% + 5px);width:min(250px,82vw);padding:9px 10px;border:1px solid var(--ms-line-strong);border-radius:8px;background:var(--ms-surface);box-shadow:0 8px 22px var(--ms-shadow);font-size:11px;display:grid;gap:6px}
.ms-workspace .ms-info-pop dl{margin:0;display:grid;grid-template-columns:auto 1fr;gap:4px 10px;align-items:baseline}
.ms-workspace .ms-info-pop dt{color:var(--ms-muted);font-size:10.5px}
.ms-workspace .ms-info-pop dd{margin:0;text-align:end;font-variant-numeric:tabular-nums}
.ms-workspace .ms-info-pop code{font:600 10.5px/1.3 ${MONO};padding:1px 5px;border-radius:4px;background:var(--ms-base);border:1px solid var(--ms-line)}
.ms-workspace .ms-warn{margin:0;padding:5px 7px;border-radius:5px;border-inline-start:2px solid var(--dsw-alias-state-warn-primary,#d9822b);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#d9822b) 10%,transparent);color:var(--ms-ink);font-size:10.5px}

/* Appearance drawer */
.ms-workspace .ms-customize{padding:9px;border:1px solid var(--ms-line-strong);border-radius:9px;background:var(--ms-surface);box-shadow:0 3px 10px var(--ms-shadow)}
.ms-workspace .ms-looks{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
.ms-workspace .ms-nav{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
.ms-workspace .ms-looks button{--preview-accent:var(--ms-accent);min-width:0;position:relative;display:grid;gap:5px;justify-items:start;border:1px solid var(--ms-line-strong);border-radius:7px;background:var(--ms-base);color:var(--ms-ink);text-align:start;padding:5px;overflow-wrap:anywhere}
.ms-workspace .ms-looks button:hover{border-color:var(--preview-accent)}
.ms-workspace .ms-looks button[aria-pressed=true]{border-color:var(--preview-accent);outline:2px solid var(--preview-accent);outline-offset:-2px}
.ms-workspace .ms-looks svg{display:block;width:100%;height:38px;border-radius:4px;color:var(--preview-accent)}
.ms-workspace .ms-looks b{font-size:10.5px;line-height:1.25}
.ms-workspace .ms-looks [data-preview=lab]{--preview-accent:#2fb872;font-family:${MONO}}
.ms-workspace .ms-looks [data-preview=paper]{--preview-accent:#b82934;font-family:Georgia,ui-serif,serif}
.ms-workspace .ms-looks [data-preview=market]{--preview-accent:#f0b90b;font-family:${MONO}}
.ms-workspace .ms-motion{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:5px;margin-top:8px;font-size:11px}
.ms-workspace .ms-motion select{padding:3px 7px;border:1px solid var(--ms-line-strong);border-radius:5px;background:var(--ms-base)}
.ms-workspace .ms-customize small{display:block;margin-top:5px;color:var(--ms-muted);font-size:10.5px}

/* View tabs */
.ms-workspace .ms-nav{position:relative;isolation:isolate;gap:0;border-bottom:1px solid var(--ms-line);padding:0}
.ms-workspace .ms-nav button{position:relative;background:transparent;border:none;min-width:0;min-height:28px;padding:4px 6px;font-size:11.5px;color:var(--ms-muted);overflow-wrap:anywhere}
.ms-workspace .ms-nav button:hover{color:var(--ms-ink)}
.ms-workspace .ms-nav button[aria-pressed=true]{font-weight:650;color:var(--ms-accent)}
.ms-workspace .ms-track{position:absolute;inset:0;pointer-events:none;z-index:-1}
.ms-workspace .ms-track::before{content:'';display:block;width:33.333333%;height:100%;border-bottom:2px solid var(--ms-accent);transform:translateX(calc(var(--ms-index) * 100%))}
.ms-workspace[data-motion=vivid] .ms-track::before,.ms-workspace[data-motion=light] .ms-track::before{transition:transform 200ms cubic-bezier(.2,.8,.2,1)}
.ms-workspace .ms-pane{min-height:0;overflow:auto;flex:1 1 auto;padding:1px}.ms-workspace>*:not(.ms-pane){flex-shrink:0}
.ms-workspace>p[role]{margin:0;padding:8px 10px;border:1px solid var(--ms-line);border-radius:7px;background:var(--ms-surface);color:var(--ms-muted)}

/* ── Signal desk: benchtop Digital Storage Oscilloscope chassis ───────── */
.ms-workspace[data-skin=lab]{
  --ms-ink:#d8e4dd;--ms-muted:#7fa590;--ms-accent:#3dff8f;--ms-surface:#23272c;--ms-raised:#2b3036;
  --ms-line:#343a41;--ms-line-strong:#464e57;--ms-base:#181b1f;
  --ms-tint:#1e2328;--ms-accent-soft:#103322;--ms-shadow:rgba(0,0,0,.6);
  font-family:${MONO};font-variant-numeric:tabular-nums;gap:8px;padding:10px;
  background:radial-gradient(120% 60% at 50% 0%,#262b31,#171a1e 65%,#121417);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.07);
}
.ms-workspace[data-skin=lab] .ms-top{
  padding:7px 9px;border:1px solid #0d0f11;border-radius:6px;
  background:linear-gradient(180deg,#2d3238,#1f2328);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.1),0 1px 2px rgba(0,0,0,.55);
}
.ms-workspace[data-skin=lab] .ms-mark{
  border:1px solid #2a7a52;border-radius:3px;background:#04160d;color:#3dff8f;
  box-shadow:inset 0 0 6px rgba(61,255,143,.25);text-shadow:0 0 6px rgba(61,255,143,.75);
}
.ms-workspace[data-skin=lab] .ms-edition{color:#3dff8f;letter-spacing:.14em;text-shadow:0 0 6px rgba(61,255,143,.45)}
.ms-workspace[data-skin=lab] .ms-byline strong{font-size:12.5px;letter-spacing:.02em;color:#eef5f0}
.ms-workspace[data-skin=lab] .ms-scope,.ms-workspace[data-skin=lab] .ms-info>summary,.ms-workspace[data-skin=lab] .ms-gear{
  border:1px solid #0b0d0f;border-radius:3px;background:linear-gradient(180deg,#393f46,#25292e);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.12),0 1px 1px rgba(0,0,0,.5);color:#b8c4be;
}
.ms-workspace[data-skin=lab] .ms-scope button{border-radius:2px;font-size:9.5px;text-transform:uppercase;letter-spacing:.06em;color:#9aa8a1;padding:2px 6px}
.ms-workspace[data-skin=lab] .ms-scope button[aria-pressed=true]{background:#062314;color:#3dff8f;box-shadow:inset 0 0 5px rgba(61,255,143,.35);text-shadow:0 0 5px rgba(61,255,143,.6)}
.ms-workspace[data-skin=lab] .ms-info[data-warn]>summary{color:#ffc53d;border-color:#ffc53d88}
.ms-workspace[data-skin=lab] .ms-info-pop,.ms-workspace[data-skin=lab] .ms-customize{border:1px solid #2a7a52;border-radius:4px;background:#101513;color:#d8e4dd}
.ms-workspace[data-skin=lab] .ms-info-pop code{background:#04160d;border-color:#1f5e3e;color:#3dff8f}
.ms-workspace[data-skin=lab] .ms-looks button{background:#161a1d;border-color:#343a41;border-radius:4px;color:#d8e4dd}
.ms-workspace[data-skin=lab] .ms-motion select{background:#04160d;color:#d8e4dd;border-color:#2a7a52;border-radius:3px}
.ms-workspace[data-skin=lab] .ms-nav{
  gap:4px;padding:3px;border:1px solid #0b0d0f;border-radius:5px;background:#111316;
  box-shadow:inset 0 1px 3px rgba(0,0,0,.75);
}
.ms-workspace[data-skin=lab] .ms-nav button{
  min-height:27px;border-radius:3px;font-size:10px;text-transform:uppercase;letter-spacing:.06em;color:#9aa8a1;
  border:1px solid #2c3137;background:linear-gradient(180deg,#2e333a,#202429);
}
.ms-workspace[data-skin=lab] .ms-nav button[aria-pressed=true]{
  color:#3dff8f;border-color:#2a7a52;background:linear-gradient(180deg,#092818,#05180e);
  box-shadow:inset 0 -2px 0 #3dff8f,0 0 8px rgba(61,255,143,.2);text-shadow:0 0 6px rgba(61,255,143,.65);
}
.ms-workspace[data-skin=lab] .ms-track{display:none}

/* ── Field notes: ruled fountain-pen lab notebook ─────────────────────── */
.ms-workspace[data-skin=paper]{
  --ms-ink:#1f2d5a;--ms-muted:#5c6584;--ms-accent:#b82934;--ms-surface:#fcf7e8;--ms-raised:#f3ebd3;
  --ms-line:#cfc4a8;--ms-line-strong:#b3a484;--ms-base:#f7f1df;
  --ms-tint:#efe6cc;--ms-accent-soft:rgba(255,225,77,.5);--ms-shadow:rgba(60,40,10,.22);
  gap:9px;padding:12px 12px 14px 32px;line-height:1.5;color:var(--ms-ink);
  background-color:#f7f1df;
  background-image:
    radial-gradient(circle at 12px 46px,rgba(90,75,50,.22) 4.5px,transparent 5px),
    radial-gradient(circle at 12px 50%,rgba(90,75,50,.22) 4.5px,transparent 5px),
    radial-gradient(circle at 12px calc(100% - 46px),rgba(90,75,50,.22) 4.5px,transparent 5px),
    linear-gradient(90deg,transparent 22px,rgba(199,48,58,.42) 22px 23px,transparent 23px 25px,rgba(199,48,58,.28) 25px 26px,transparent 26px),
    repeating-linear-gradient(180deg,transparent 0 23px,rgba(92,138,196,.22) 23px 24px);
  box-shadow:inset 4px 0 8px -4px rgba(70,50,15,.22);
}
.ms-workspace[data-skin=paper] .ms-top{border-bottom:2px double rgba(184,41,52,.55);padding-bottom:6px}
.ms-workspace[data-skin=paper] .ms-mark{border:0;background:transparent;font:italic 700 22px/1 Georgia,serif;color:var(--ms-accent)}
.ms-workspace[data-skin=paper] .ms-edition{font:italic 600 10.5px/1.1 Georgia,ui-serif,serif;letter-spacing:.08em;text-transform:none;color:var(--ms-accent)}
.ms-workspace[data-skin=paper] .ms-byline strong{font:700 16px/1.2 ${HAND};color:#1a2752}
.ms-workspace[data-skin=paper] .ms-scope{border:1.5px solid #1f2d5a;border-radius:255px 15px 225px 15px/15px 225px 15px 255px;background:rgba(255,253,245,.7)}
.ms-workspace[data-skin=paper] .ms-scope button{font-family:${HAND};font-size:11.5px;color:#4e587a}
.ms-workspace[data-skin=paper] .ms-scope button[aria-pressed=true]{background:rgba(255,225,77,.7);color:#1a2752;font-weight:700}
.ms-workspace[data-skin=paper] .ms-info>summary,.ms-workspace[data-skin=paper] .ms-gear{
  border:1.5px solid #1f2d5a;border-radius:55% 45% 50% 50%/45% 55% 45% 55%;background:rgba(255,253,245,.75);color:#1f2d5a;
}
.ms-workspace[data-skin=paper] .ms-info-pop,.ms-workspace[data-skin=paper] .ms-customize{
  background:#fffdf4;border:1px solid #c9bc9c;border-radius:2px;box-shadow:3px 6px 14px -4px rgba(60,40,10,.32);font-family:Georgia,ui-serif,serif;
}
.ms-workspace[data-skin=paper] .ms-looks button{background:#faf4e4;border-color:#c9bc9c;border-radius:3px}
.ms-workspace[data-skin=paper] .ms-nav{border-bottom:1.5px solid #1f2d5a55}
.ms-workspace[data-skin=paper] .ms-nav button{font:600 13px/1.2 ${HAND};color:#4e587a}
.ms-workspace[data-skin=paper] .ms-nav button[aria-pressed=true]{color:#1a2752;font-weight:700}
.ms-workspace[data-skin=paper] .ms-track::before{
  height:52%;margin-top:11px;border:0;border-radius:4px 8px 3px 6px;
  background:linear-gradient(100deg,rgba(255,225,77,.78),rgba(255,218,55,.5));
}

/* ── Trading desk: obsidian financial terminal ────────────────────────── */
.ms-workspace[data-skin=market]{
  --ms-ink:#d1d4dc;--ms-muted:#787b86;--ms-accent:#f0b90b;--ms-surface:#131722;--ms-raised:#1e222d;
  --ms-line:#242834;--ms-line-strong:#363a45;--ms-base:#0b0e11;
  --ms-tint:#131722;--ms-accent-soft:rgba(240,185,11,.14);--ms-shadow:rgba(0,0,0,.6);
  font-family:${MONO};font-variant-numeric:tabular-nums;gap:8px;padding:10px;
  background:#0b0e11;color:var(--ms-ink);
}
.ms-workspace[data-skin=market] .ms-top{
  padding:7px 9px;border:1px solid #242834;border-radius:4px;background:#131722;
}
.ms-workspace[data-skin=market] .ms-mark{
  border:1px solid #f0b90b66;border-radius:3px;background:#1e222d;color:#f0b90b;
}
.ms-workspace[data-skin=market] .ms-edition{color:#f0b90b;letter-spacing:.12em}
.ms-workspace[data-skin=market] .ms-byline strong{font-size:13px;color:#f7f8fa}
.ms-workspace[data-skin=market] .ms-scope,.ms-workspace[data-skin=market] .ms-info>summary,.ms-workspace[data-skin=market] .ms-gear{
  border-color:#2a2e39;border-radius:3px;background:#1e222d;color:#b2b5be;
}
.ms-workspace[data-skin=market] .ms-scope button{border-radius:2px;font-size:10px;text-transform:uppercase;color:#787b86}
.ms-workspace[data-skin=market] .ms-scope button[aria-pressed=true]{background:#2b313f;color:#f0b90b}
.ms-workspace[data-skin=market] .ms-info-pop,.ms-workspace[data-skin=market] .ms-customize{background:#131722;border-color:#363a45;border-radius:4px}
.ms-workspace[data-skin=market] .ms-info-pop code{background:#0b0e11;border-color:#2a2e39;color:#f0b90b}
.ms-workspace[data-skin=market] .ms-looks button{background:#0b0e11;border-color:#2a2e39;border-radius:4px;color:#d1d4dc}
.ms-workspace[data-skin=market] .ms-motion select{background:#0b0e11;border-color:#363a45;border-radius:3px;color:#d1d4dc}
.ms-workspace[data-skin=market] .ms-nav{border-bottom:1px solid #242834;background:#131722;border-radius:4px 4px 0 0}
.ms-workspace[data-skin=market] .ms-nav button{font-size:10.5px;text-transform:uppercase;letter-spacing:.05em;color:#787b86}
.ms-workspace[data-skin=market] .ms-nav button[aria-pressed=true]{color:#f0b90b}
.ms-workspace[data-skin=market] .ms-track::before{border-bottom:2px solid #f0b90b}
@media(prefers-reduced-motion:reduce){.ms-workspace *,.ms-workspace *::before{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
`;
