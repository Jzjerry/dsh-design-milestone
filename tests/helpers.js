import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/**
 * Plain child_process runner with the same shape as the Host subprocess adapter,
 * so the engine can be tested without a live Harness.
 */
export function makeExec() {
  // A hosted `node --test` is a separate suite. Inheriting the outer runner's
  // marker makes Node skip discovery and exit successfully even for failing tests.
  const { NODE_TEST_CONTEXT, ...env } = process.env;
  return async (argv, { cwd, timeoutMs, signal } = {}) =>
    new Promise((resolve) => {
      execFile(
        argv[0],
        argv.slice(1),
        { cwd, env, timeout: timeoutMs, signal, maxBuffer: 8 * 1024 * 1024, encoding: 'utf8' },
        (error, stdout, stderr) => {
          const code = error ? (typeof error.code === 'number' ? error.code : 1) : 0;
          resolve({ code, stdout: stdout ?? '', stderr: stderr ?? '', timedOut: error?.killed === true });
        },
      );
    });
}

/** Create a throwaway Git repository with one initial commit. */
export async function makeRepo(files = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'milestone-test-'));
  const exec = makeExec();
  const git = (...args) => exec(['git', ...args], { cwd: root });

  await git('init', '--initial-branch=main');
  await git('config', 'user.email', 'test@example.com');
  await git('config', 'user.name', 'Milestone Test');
  await git('config', 'commit.gpgsign', 'false');

  const defaults = {
    'README.md': '# fixture\n',
    ...files,
  };
  for (const [relative, content] of Object.entries(defaults)) {
    const file = path.join(root, relative);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content, 'utf8');
  }
  await git('add', '-A');
  await git('commit', '-m', 'initial');

  return {
    root,
    exec,
    git: async (...args) => git(...args),
    write: async (relative, content) => {
      const file = path.join(root, relative);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, content, 'utf8');
    },
  };
}

export const silentLogger = { info() {}, warn() {} };
