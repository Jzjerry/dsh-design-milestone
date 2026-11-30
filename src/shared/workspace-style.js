export const workspaceCss = `
.ms-workspace {
  --ms-ink:var(--dsw-alias-label-primary); --ms-muted:var(--dsw-alias-label-secondary);
  --ms-accent:var(--dsw-alias-brand-primary); --ms-surface:var(--dsw-alias-bg-layer-1); --ms-line:var(--dsw-alias-border-l1);
  --ms-base:var(--dsw-alias-bg-base); --ms-tint:color-mix(in srgb,var(--ms-base) 91%,var(--ms-accent));
  height:100%;min-height:0;box-sizing:border-box;display:flex;flex-direction:column;gap:8px;padding:12px;
  overflow:auto;color:var(--ms-ink);background:var(--ms-base);font:inherit;font-size:12px;line-height:1.4;
}
.ms-workspace [hidden]{display:none!important}.ms-workspace :focus-visible{outline:2px solid var(--ms-ink);outline-offset:1px}
.ms-workspace button{cursor:pointer}.ms-workspace button:disabled{cursor:default}.ms-workspace button,.ms-workspace select{font:inherit;color:inherit}
.ms-workspace .ms-top{display:flex;align-items:center;gap:10px;padding:5px 0 8px;border-bottom:1px solid var(--ms-line)}
.ms-workspace .ms-byline{flex:1;min-width:0}.ms-workspace .ms-edition{display:block;color:var(--ms-muted);font:600 10px/1.4 ui-monospace,monospace;letter-spacing:.09em;text-transform:uppercase}
.ms-workspace .ms-byline strong{font-size:17px;line-height:1.2;overflow-wrap:anywhere}.ms-workspace .ms-mark{font:700 23px/1 ui-monospace,monospace;color:var(--ms-accent)}
.ms-workspace .ms-top button,.ms-workspace .ms-meta select,.ms-workspace .ms-motion select{padding:5px 7px;border:1px solid var(--ms-line);border-radius:5px;background:var(--ms-surface);max-width:100%}
.ms-workspace .ms-meta{display:flex;align-items:center;flex-wrap:wrap;gap:4px 8px;color:var(--ms-muted);font-size:11px}
.ms-workspace .ms-customize{padding:9px;border:1px solid var(--ms-line);border-radius:8px;background:var(--ms-surface)}
.ms-workspace .ms-looks,.ms-workspace .ms-nav{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
.ms-workspace .ms-looks button{min-width:0;position:relative;display:grid;gap:5px;justify-items:start;border:1px solid var(--ms-line);border-radius:5px;background:var(--ms-base);text-align:start;padding:5px;overflow-wrap:anywhere}
.ms-workspace .ms-looks button[aria-pressed=true]{outline:2px solid var(--ms-ink);outline-offset:-2px}.ms-workspace .ms-looks svg{display:block;width:100%;height:32px;color:var(--ms-ink)}
.ms-workspace .ms-looks b{font-size:11px}.ms-workspace .ms-looks [data-preview=lab]{background:color-mix(in srgb,var(--ms-base) 80%,var(--dsw-alias-state-success-primary));font-family:ui-monospace,monospace}
.ms-workspace .ms-looks [data-preview=paper]{background:color-mix(in srgb,var(--ms-base) 87%,var(--dsw-alias-state-warn-primary));font-family:ui-serif,Georgia,serif}
.ms-workspace .ms-motion{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:4px;margin-top:9px}.ms-workspace .ms-customize small{color:var(--ms-muted)}
.ms-workspace .ms-nav{position:relative;isolation:isolate;gap:0;border-radius:7px;padding:3px;background:var(--ms-surface);border:1px solid var(--ms-line)}
.ms-workspace .ms-nav button{position:relative;background:transparent;border:none;border-radius:4px;min-width:0;min-height:30px;padding:4px;overflow-wrap:anywhere}
.ms-workspace .ms-nav button[aria-pressed=true]{font-weight:700}.ms-workspace .ms-track{position:absolute;inset:3px;pointer-events:none;z-index:-1}.ms-workspace .ms-track::before{content:'';display:block;width:33.333333%;height:100%;box-sizing:border-box;background:var(--ms-tint);border-radius:4px;border-bottom:2px solid var(--ms-ink);transform:translateX(calc(var(--ms-index) * 100%))}
.ms-workspace[data-motion=vivid] .ms-track::before{transition:transform 240ms cubic-bezier(.2,.8,.2,1)}
.ms-workspace .ms-pane{min-height:0;overflow:auto;flex:1 1 auto;padding:2px}.ms-workspace>*:not(.ms-pane){flex-shrink:0}
.ms-workspace[data-skin=lab]{--ms-accent:var(--dsw-alias-state-success-primary);--ms-tint:color-mix(in srgb,var(--ms-base) 86%,var(--ms-accent));font-family:ui-monospace,monospace;font-variant-numeric:tabular-nums;gap:6px;background:linear-gradient(145deg,var(--ms-tint),var(--ms-base) 42%)}
.ms-workspace[data-skin=lab] .ms-top{border:1px solid var(--ms-line);border-left:4px solid var(--ms-accent);background:var(--ms-surface);padding:8px}.ms-workspace[data-skin=lab] .ms-mark{padding:3px;border:1px dashed var(--ms-accent)}
.ms-workspace[data-skin=lab] .ms-nav,.ms-workspace[data-skin=lab] .ms-track::before{border-radius:0}
.ms-workspace[data-skin=paper]{--ms-accent:var(--dsw-alias-state-warn-primary);--ms-tint:color-mix(in srgb,var(--ms-base) 87%,var(--ms-accent));background:linear-gradient(90deg,var(--ms-tint),var(--ms-base) 8%,var(--ms-tint) 160%);line-height:1.55}
.ms-workspace[data-skin=paper] .ms-top{border-bottom:3px double var(--ms-muted)}.ms-workspace[data-skin=paper] .ms-byline strong{font:italic 700 19px/1.25 ui-serif,Georgia,serif}.ms-workspace[data-skin=paper] .ms-mark{font:italic 26px/1 Georgia,serif}.ms-workspace[data-skin=paper] .ms-nav{background:transparent;border-width:0 0 1px;border-radius:0}
@media(prefers-reduced-motion:reduce){.ms-workspace *,.ms-workspace *::before{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
`;
