/**
 * Git adapter.
 *
 * Every command goes through an injected `exec(argv, options)` so production
 * uses the DSH subprocess service and tests can use a plain child_process
 * runner without a live Harness.
 */
import { ErrorCode, MilestoneError } from '../shared/errors.js';

/**
 * @typedef {(argv: readonly string[], options: { cwd: string, timeoutMs?: number, signal?: AbortSignal, env?: Record<string,string> })
 *   => Promise<{ code: number | null, stdout: string, stderr: string }>} ExecFn
 */

export class Git {
  /**
   * @param {{ exec: ExecFn, root: string }} options
   */
  constructor({ exec, root }) {
    this.exec = exec;
    this.root = root;
  }

  /**
   * @param {ExecFn} exec
   * @param {string} cwd
   */
  static async discover(exec, cwd) {
    const result = await exec(['git', 'rev-parse', '--show-toplevel'], { cwd });
    if (result.code !== 0) {
      throw new MilestoneError(ErrorCode.NOT_GIT_REPO, 'The working directory is not inside a Git repository', {
        cwd,
        stderr: result.stderr.trim().slice(0, 400),
      });
    }
    const root = result.stdout.trim();
    if (!root) {
      throw new MilestoneError(ErrorCode.NOT_GIT_REPO, 'Git reported no repository root', { cwd });
    }
    return new Git({ exec, root });
  }

  /**
   * @param {readonly string[]} args
   * @param {{ allowFailure?: boolean, timeoutMs?: number, signal?: AbortSignal }} [options]
   */
  async run(args, options = {}) {
    const result = await this.exec(['git', ...args], {
      cwd: this.root,
      timeoutMs: options.timeoutMs,
      signal: options.signal,
    });
    if (result.code !== 0 && !options.allowFailure) {
      throw new MilestoneError(ErrorCode.GIT_FAILED, `git ${args.join(' ')} failed`, {
        exitCode: result.code,
        stderr: result.stderr.trim().slice(0, 800),
      });
    }
    return result;
  }

  async head() {
    const result = await this.run(['rev-parse', 'HEAD']);
    return result.stdout.trim();
  }

  async sequenceInfo(revision = 'HEAD') {
    const result = await this.run(['log', '-1', '--format=%H%x00%P%x00%ct%x00%D%x00%s', revision]);
    const [id, parents, epoch, refs, subject] = result.stdout.replace(/\n$/, '').split('\u0000');
    return {
      id,
      parents: parents ? parents.split(' ').filter(Boolean) : [],
      committedAt: new Date(Number(epoch) * 1000).toISOString(),
      refs: refs ?? '',
      subject: subject ?? '',
    };
  }

  async currentBranch() {
    const result = await this.run(['rev-parse', '--abbrev-ref', 'HEAD'], { allowFailure: true });
    const name = result.stdout.trim();
    return result.code === 0 && name !== 'HEAD' ? name : null;
  }

  /** @returns {Promise<{ path: string, status: string }[]>} */
  async status() {
    const result = await this.run(['status', '--porcelain=v1', '--untracked-files=all']);
    return result.stdout
      .split('\n')
      .filter((line) => line.trim() !== '')
      .map((line) => ({ status: line.slice(0, 2), path: line.slice(3) }));
  }

  /**
   * Stage exactly the given paths and commit them.
   *
   * @param {readonly string[]} paths
   * @param {string} message
   */
  async commit(paths, message) {
    await this.run(['add', '--', ...paths]);
    const staged = await this.run(['diff', '--cached', '--name-only']);
    if (staged.stdout.trim() === '') {
      throw new MilestoneError(ErrorCode.INVALID_ARGUMENT, 'No staged changes for the requested commit paths', { paths });
    }
    await this.run(['commit', '-m', message]);
    return this.sequenceInfo('HEAD');
  }

  /** @param {string} file */
  async isTracked(file) {
    const result = await this.run(['ls-files', '-z', '--error-unmatch', '--', `:(literal)${file}`], { allowFailure: true });
    return result.code === 0 && result.stdout.split('\0').includes(file) && file !== '';
  }

  /** Ignored, untracked outputs only; a tracked file stays eligible even if ignored. */
  async ignoredPaths(prefixes) {
    const { stdout } = await this.run([
      'ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--',
      ...prefixes.map((prefix) => `:(literal)${prefix}`),
    ]);
    return new Set(stdout.split('\0').slice(0, -1));
  }

  /**
   * @param {string} dir
   * @param {string} revision
   */
  async addWorktree(dir, revision) {
    await this.run(['worktree', 'add', '--detach', dir, revision]);
    return dir;
  }

  /**
   * Create a fully independent snapshot for an OS-sandboxed evaluation.
   * Unlike a worktree, its `.git` directory and object database live inside the
   * snapshot, so the evaluator never needs access to the source repository.
   *
   * @param {string} dir
   * @param {string} revision
   */
  async addClone(dir, revision) {
    await this.run(['clone', '--quiet', '--no-hardlinks', '--no-checkout', this.root, dir]);
    const checkedOut = await this.exec(['git', 'checkout', '--quiet', '--detach', revision], { cwd: dir });
    if (checkedOut.code !== 0) {
      throw new MilestoneError(ErrorCode.GIT_FAILED, `Could not check out ${revision} in the isolated clone`, {
        stderr: checkedOut.stderr.trim().slice(0, 800),
      });
    }
    return dir;
  }

  /** @param {string} dir */
  async removeWorktree(dir) {
    return this.run(['worktree', 'remove', '--force', dir], { allowFailure: true });
  }

  /**
   * @param {string} revision
   * @param {string} ref
   * @param {string} message
   */
  async notesAdd(revision, ref, message) {
    return this.run(['notes', `--ref=${ref}`, 'add', '-m', message, revision]);
  }

  /**
   * Attach a file as the note of one revision. `-F` avoids shell quoting and
   * stdin, which the subprocess adapter does not expose.
   *
   * @param {string} revision
   * @param {string} ref
   * @param {string} file
   */
  async notesAddFile(revision, ref, file) {
    const result = await this.run(['notes', `--ref=${ref}`, 'add', '-f', '-F', file, revision], { allowFailure: true });
    if (result.code !== 0) {
      throw new MilestoneError(ErrorCode.GIT_FAILED, 'Could not write the Milestone journal note', {
        stderr: result.stderr.trim().slice(0, 400),
      });
    }
    return true;
  }

  /**
   * Every note as `{ note, revision }`, newest revision first.
   *
   * @param {string} ref
   */
  async notesList(ref) {
    const result = await this.run(['notes', `--ref=${ref}`, 'list'], { allowFailure: true });
    if (result.code !== 0) return [];
    const entries = [];
    for (const line of result.stdout.split('\n')) {
      const [note, revision] = line.trim().split(/\s+/);
      if (note && revision) entries.push({ note, revision });
    }
    return entries;
  }

  /**
   * @param {string} revision
   * @param {string} ref
   */
  async notesShow(revision, ref) {
    const result = await this.run(['notes', `--ref=${ref}`, 'show', revision], { allowFailure: true });
    if (result.code !== 0) return null;
    return result.stdout;
  }

  /**
   * Create a branch at `revision` in a dedicated worktree so the user keeps
   * their current checkout.
   *
   * @param {string} branch
   * @param {string} directory
   * @param {string} revision
   */
  async branchWorktree(branch, directory, revision) {
    const result = await this.run(['worktree', 'add', '-b', branch, directory, revision], { allowFailure: true });
    if (result.code !== 0) {
      throw new MilestoneError(ErrorCode.BRANCH_FAILED, `Could not create branch '${branch}'`, {
        stderr: result.stderr.trim().slice(0, 800),
      });
    }
    return { branch, directory };
  }

  /** Stable project identity that survives clones. */
  async repoId() {
    const result = await this.run(['remote', 'get-url', 'origin'], { allowFailure: true });
    const remote = result.code === 0 ? result.stdout.trim() : '';
    if (remote) return remote;
    return this.root;
  }
}
