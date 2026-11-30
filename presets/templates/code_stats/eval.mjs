#!/usr/bin/env node
/**
 * Starter evaluation script for the `code_stats` preset.
 *
 * Copy it into your project as `scripts/milestone/eval.mjs` and commit it: a
 * tracked entry point is required whenever the pipeline runs in a worktree.
 *
 * It writes one JSON document that the preset extractors read:
 *   { total_loc, code_files, max_file_loc, test_pass_rate }
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const OUT = join('.dsh', 'milestone', 'eval-out', 'code-stats.json');
const SOURCE_EXT = new Set([
  '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.rs', '.go', '.c', '.h',
  '.cc', '.cpp', '.hpp', '.java', '.kt', '.rb', '.php', '.cs', '.swift', '.scala',
  '.sv', '.vhd', '.vhdl', '.v', '.tcl', '.lua', '.sh',
]);

function trackedFiles() {
  const result = spawnSync('git', ['ls-files', '-z'], { encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`git ls-files failed: ${result.stderr}`);
  }
  return result.stdout.split('\0').filter(Boolean);
}

function extension(name) {
  const index = name.lastIndexOf('.');
  return index < 0 ? '' : name.slice(index).toLowerCase();
}

const files = trackedFiles().filter((file) => SOURCE_EXT.has(extension(file)));
let totalLoc = 0;
let maxFileLoc = 0;
for (const file of files) {
  let text = '';
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    continue;
  }
  const lines = text.split('\n').filter((line) => line.trim() !== '').length;
  totalLoc += lines;
  maxFileLoc = Math.max(maxFileLoc, lines);
}

const hasTests = files.some((file) => /(^|\/)(tests?|__tests__)\//.test(file) || /\.(test|spec)\.[^.]+$/.test(file));
let testPassRate = 0;
if (hasTests) {
  const run = spawnSync(process.execPath, ['--test'], { encoding: 'utf8', timeout: 120_000 });
  testPassRate = run.status === 0 ? 1 : 0;
} else {
  // No suite in the project: report a neutral 1 rather than failing the run.
  testPassRate = 1;
}

const report = {
  total_loc: totalLoc,
  code_files: files.length,
  max_file_loc: maxFileLoc,
  test_pass_rate: testPassRate,
  generated_at: new Date().toISOString(),
};

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
process.stdout.write(`${JSON.stringify(report)}\n`);
