#!/usr/bin/env node
/**
 * Bundle the Client half (Chart.js included) into the single served file
 * `client.js`. The committed output keeps the installed bundle dependency-free:
 * `chart.js` and `esbuild` are development dependencies only.
 */
import { build } from 'esbuild';

await build({
  entryPoints: ['client.src.js'],
  outfile: 'client.js',
  bundle: true,
  loader: { '.svg': 'dataurl' },
  format: 'iife',
  target: ['es2022'],
  minify: true,
  legalComments: 'none',
  logLevel: 'info',
});
