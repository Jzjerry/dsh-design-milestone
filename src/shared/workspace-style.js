export const workspaceCss = `
.ms-workspace {
  --ms-ink:var(--dsw-alias-label-primary); --ms-muted:var(--dsw-alias-label-secondary);
  --ms-accent:var(--dsw-alias-brand-primary); --ms-surface:var(--dsw-alias-bg-layer-1); --ms-raised:var(--dsw-alias-bg-layer-2);
  --ms-line:var(--dsw-alias-border-l1); --ms-line-strong:var(--dsw-alias-border-l2); --ms-base:var(--dsw-alias-bg-base);
  --ms-tint:color-mix(in srgb,var(--ms-base) 86%,var(--ms-accent));
  --ms-accent-soft:color-mix(in srgb,var(--ms-surface) 80%,var(--ms-accent));
  --ms-shadow:color-mix(in srgb,var(--ms-ink) 8%,transparent);
  height:100%;min-height:0;box-sizing:border-box;display:flex;flex-direction:column;gap:10px;padding:14px;
  overflow:auto;color:var(--ms-ink);background:var(--ms-base);font:inherit;font-size:12px;line-height:1.45;accent-color:var(--ms-accent);
}
.ms-workspace *{box-sizing:border-box}.ms-workspace [hidden]{display:none!important}.ms-workspace :focus-visible{outline:2px solid var(--ms-accent);outline-offset:2px}
.ms-workspace button{cursor:pointer}.ms-workspace button:disabled{cursor:default;opacity:.5}.ms-workspace button,.ms-workspace select{font:inherit;color:inherit}
.ms-workspace .ms-top{display:flex;align-items:center;gap:11px;padding:2px 0 12px;border-bottom:1px solid var(--ms-line-strong)}
.ms-workspace .ms-byline{flex:1;min-width:0}.ms-workspace .ms-edition{display:block;margin-bottom:2px;color:var(--ms-accent);font:650 10px/1.4 ui-monospace,monospace;letter-spacing:.1em;text-transform:uppercase}
.ms-workspace .ms-byline strong{display:block;font-size:18px;line-height:1.2;letter-spacing:-.015em;overflow-wrap:anywhere}
.ms-workspace .ms-mark{display:grid;place-items:center;flex:0 0 34px;width:34px;height:34px;border:1px solid color-mix(in srgb,var(--ms-line) 55%,var(--ms-accent));border-radius:9px;background:var(--ms-accent-soft);font:700 21px/1 ui-monospace,monospace;color:var(--ms-accent)}
.ms-workspace .ms-top button,.ms-workspace .ms-meta select,.ms-workspace .ms-motion select{padding:5px 8px;border:1px solid var(--ms-line-strong);border-radius:6px;background:var(--ms-surface);max-width:100%}
.ms-workspace .ms-top button:hover,.ms-workspace .ms-motion select:hover{border-color:var(--ms-accent);background:var(--ms-accent-soft)}
.ms-workspace .ms-meta{display:flex;align-items:center;flex-wrap:wrap;gap:5px 9px;color:var(--ms-muted);font-size:11px}
.ms-workspace .ms-meta code{padding:2px 5px;border:1px solid var(--ms-line);border-radius:4px;background:var(--ms-surface);color:var(--ms-ink);font-size:10px}
.ms-workspace .ms-customize{padding:10px;border:1px solid var(--ms-line);border-radius:10px;background:var(--ms-tint);box-shadow:0 2px 8px var(--ms-shadow)}
.ms-workspace .ms-looks,.ms-workspace .ms-nav{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}
.ms-workspace .ms-looks button{--preview-accent:var(--dsw-alias-brand-primary);min-width:0;position:relative;display:grid;gap:6px;justify-items:start;border:1px solid var(--ms-line);border-radius:7px;background:color-mix(in srgb,var(--ms-base) 92%,var(--preview-accent));color:var(--ms-ink);text-align:start;padding:6px;overflow-wrap:anywhere}
.ms-workspace .ms-looks button:hover{border-color:var(--preview-accent)}.ms-workspace .ms-looks button[aria-pressed=true]{border-color:var(--preview-accent);outline:2px solid var(--preview-accent);outline-offset:-3px}
.ms-workspace .ms-looks svg{display:block;box-sizing:border-box;width:100%;height:38px;padding:3px;border-radius:4px;background:color-mix(in srgb,var(--ms-base) 84%,var(--preview-accent));color:var(--preview-accent)}
.ms-workspace .ms-looks b{font-size:11px}.ms-workspace .ms-looks [data-preview=lab]{--preview-accent:var(--dsw-alias-state-success-primary);font-family:ui-monospace,monospace}
.ms-workspace .ms-looks [data-preview=paper]{--preview-accent:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 72%,var(--ms-ink));font-family:ui-serif,Georgia,serif}
.ms-workspace .ms-motion{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:5px;margin-top:10px}.ms-workspace .ms-customize small{display:block;margin-top:6px;color:var(--ms-muted)}
.ms-workspace .ms-nav{position:relative;isolation:isolate;gap:0;border:1px solid var(--ms-line);border-radius:8px;padding:3px;background:var(--ms-tint)}
.ms-workspace .ms-nav button{position:relative;background:transparent;border:none;border-radius:5px;min-width:0;min-height:31px;padding:4px;overflow-wrap:anywhere}
.ms-workspace .ms-nav button[aria-pressed=true]{font-weight:700;color:var(--ms-accent)}
.ms-workspace .ms-track{position:absolute;inset:3px;pointer-events:none;z-index:-1}.ms-workspace .ms-track::before{content:'';display:block;width:33.333333%;height:100%;box-sizing:border-box;background:var(--ms-surface);border:1px solid color-mix(in srgb,var(--ms-line) 65%,var(--ms-accent));border-bottom:2px solid var(--ms-accent);border-radius:5px;box-shadow:0 1px 3px var(--ms-shadow);transform:translateX(calc(var(--ms-index) * 100%))}
.ms-workspace[data-motion=vivid] .ms-track::before{transition:transform 240ms cubic-bezier(.2,.8,.2,1)}
.ms-workspace .ms-pane{min-height:0;overflow:auto;flex:1 1 auto;padding:2px}.ms-workspace>*:not(.ms-pane){flex-shrink:0}
.ms-workspace>p[role]{margin:0;padding:9px 10px;border:1px solid var(--ms-line);border-radius:7px;background:var(--ms-surface);color:var(--ms-muted)}
.ms-workspace[data-skin=lab]{--ms-accent:var(--dsw-alias-state-success-primary);--ms-tint:color-mix(in srgb,var(--ms-base) 78%,var(--ms-accent));--ms-accent-soft:color-mix(in srgb,var(--ms-surface) 72%,var(--ms-accent));--ms-line:color-mix(in srgb,var(--dsw-alias-border-l1) 72%,var(--ms-accent));font-family:ui-monospace,monospace;font-variant-numeric:tabular-nums;gap:8px;background:linear-gradient(180deg,var(--ms-tint),var(--ms-base) 230px)}
.ms-workspace[data-skin=lab] .ms-top{border:1px solid var(--ms-line);border-left:4px solid var(--ms-accent);border-radius:4px;background:color-mix(in srgb,var(--ms-surface) 88%,var(--ms-accent));padding:9px}
.ms-workspace[data-skin=lab] .ms-mark{border:1px dashed var(--ms-accent);border-radius:2px;background:transparent}.ms-workspace[data-skin=lab] .ms-byline strong{font-size:16px;letter-spacing:0}
.ms-workspace[data-skin=lab] .ms-nav,.ms-workspace[data-skin=lab] .ms-track::before,.ms-workspace[data-skin=lab] .ms-customize{border-radius:2px}
.ms-workspace[data-skin=lab] .ms-track::before{background:var(--ms-accent-soft);box-shadow:none}.ms-workspace[data-skin=lab] .ms-edition{letter-spacing:.14em}
.ms-workspace[data-skin=paper]{--ms-accent:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 72%,var(--ms-ink));--ms-tint:color-mix(in srgb,var(--ms-base) 82%,var(--dsw-alias-state-warn-primary));--ms-accent-soft:color-mix(in srgb,var(--ms-surface) 82%,var(--dsw-alias-state-warn-primary));background:linear-gradient(100deg,var(--ms-tint),var(--ms-base) 42%,var(--ms-tint) 170%);line-height:1.55}
.ms-workspace[data-skin=paper] .ms-top{border-bottom:3px double var(--ms-accent)}.ms-workspace[data-skin=paper] .ms-byline strong{font:italic 700 20px/1.25 ui-serif,Georgia,serif;letter-spacing:0}
.ms-workspace[data-skin=paper] .ms-mark{border:0;background:transparent;font:italic 29px/1 Georgia,serif}.ms-workspace[data-skin=paper] .ms-edition{font-family:ui-serif,Georgia,serif;letter-spacing:.12em}
.ms-workspace[data-skin=paper] .ms-nav{background:transparent;border-width:0 0 1px;border-radius:0;padding:0}.ms-workspace[data-skin=paper] .ms-track{inset:0}.ms-workspace[data-skin=paper] .ms-track::before{background:transparent;border:0;border-bottom:3px solid var(--ms-accent);border-radius:0;box-shadow:none}
.ms-workspace[data-skin=paper] .ms-customize{border-width:0 0 0 3px;border-radius:2px;box-shadow:none}.ms-workspace[data-skin=paper] .ms-meta code{border:0;border-bottom:1px solid var(--ms-line);background:transparent}
@media(prefers-reduced-motion:reduce){.ms-workspace *,.ms-workspace *::before{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
`;
