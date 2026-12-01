/**
 * The Milestone engine: one implementation shared by Agent tools and (later)
 * the panel. Nothing here depends on Cordis, so the whole pipeline is testable
 * with a plain Node runner and a real temporary Git repository.
 */
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { ErrorCode, MilestoneError, fail } from '../shared/errors.js';
import { rankRecords } from '../shared/pareto.js';
import { withTelemetryTotals } from '../shared/telemetry-totals.js';
import { coerceValue, readArtifact, runExtractor } from './extract.js';
import { compileExpression, evaluateExpression } from './formula.js';
import { canonicalJson, isContained, resolveInside, sha256, shortHash, truncate, writeFileAtomic } from './fsutil.js';
import { Git } from './git.js';
import { Journal } from './journal.js';
import { buildMatcher, isDetailTool, isProtected, targetsOf } from './protection.js';
import { buildSchema, loadPreset, metricCatalog, schemaHash, validateSchema } from './schema.js';
import { sampleAt, sessionSamples } from './telemetry.js';

const PLUGIN_VERSION = '0.1.0';
const JOURNAL_DIR = '.dsh/milestone';
/** Sidecar ref that carries the journal to every clone of the repository. */
const NOTES_REF = 'milestone';
const NOTE_VERSION = 1;


export class MilestoneService {
  /**
   * @param {{
   *   fs: import('node:fs/promises'),
   *   exec: import('./git.js').ExecFn,
   *   config: Record<string, any>,
   *   logger?: { info: (message: string) => void, warn: (message: string) => void },
   *   resolveWorkingDirectory: (agent: unknown) => Promise<string>,
   *   telemetry?: (input: { sessionId?: string }) => Promise<Record<string, unknown> | null>,
   *   sessionTimeline?: (sessionId?: string) => readonly { at: number, turns: number, tokens: number, elapsed_ms: number | null }[] | null,
   *   sessionEvents?: (sessionId: string) => Promise<{ createdAt: number, events: readonly any[] } | null>,
   * }} options
   */
  constructor({ fs, exec, config, logger, resolveWorkingDirectory, telemetry, sessionTimeline, sessionEvents }) {
    this.fs = fs;
    this.exec = exec;
    this.sandboxAvailable = exec.sandboxAvailable === true;
    this.config = config ?? {};
    this.logger = logger ?? { info: () => {}, warn: () => {} };
    this.resolveWorkingDirectory = resolveWorkingDirectory;
    this.telemetry = telemetry;
    this.sessionTimeline = sessionTimeline;
    this.sessionEvents = sessionEvents;
    /** @type {Map<string, { promise: Promise<unknown>, startedAt: string }>} */
    this.activeRuns = new Map();
    /** @type {Map<string, import('./protection.js').ProtectedMatcher>} */
    this.matchers = new Map();
    /** @type {Map<string, string>} */
    this.repoRoots = new Map();
  }

  get journalDir() {
    return this.config.milestoneDir ?? JOURNAL_DIR;
  }

  /**
   * @param {unknown} agent
   * @param {{ requireRepo?: boolean }} [options]
   */
  async context(agent, options = {}) {
    let cwd;
    try {
      cwd = await this.resolveWorkingDirectory(agent);
    } catch (error) {
      throw new MilestoneError(ErrorCode.WORKDIR_UNAVAILABLE, 'The working directory is unavailable', {
        cause: error instanceof Error ? error.message : String(error),
      });
    }
    const git = await Git.discover(this.exec, cwd);
    const repoId = await git.repoId();
    const dir = path.join(git.root, this.journalDir);
    await this.hydrateFromNotes(git, dir).catch(() => {});
    const journal = await Journal.open({ fs: this.fs, dir, repoId });
    return { git, repoId, dir, journal, cwd };
  }

  /** @param {unknown} agent */
  async projectState(agent) {
    const context = await this.context(agent);
    const index = context.journal.index();
    const schema = index.project ? await this.readSchema(context.dir) : null;
    if (schema) this.cacheMatcher(agent, context.git.root, schema);
    return { ...context, index, schema };
  }

  /**
   * Restore the local journal from the sidecar note when this checkout has none,
   * which is what a fresh clone or a second machine looks like.
   *
   * @param {import('./git.js').Git} git
   * @param {string} dir
   */
  async hydrateFromNotes(git, dir) {
    if (this.config.publish === false) return false;
    const recordsFile = path.join(dir, 'records.jsonl');
    const present = await this.fs
      .readFile(recordsFile, 'utf8')
      .then((text) => text.trim().length > 0)
      .catch(() => false);
    if (present) return false;
    const entries = await git.notesList(NOTES_REF);
    if (entries.length === 0) return false;

    let newest = null;
    for (const entry of entries.slice(0, 20)) {
      let envelope;
      try {
        envelope = JSON.parse(await git.notesShow(entry.revision, NOTES_REF));
      } catch {
        continue;
      }
      if (!envelope || envelope.version !== NOTE_VERSION) continue;
      if (!newest || String(envelope.published_at) > String(newest.envelope.published_at)) {
        newest = { envelope, revision: entry.revision };
      }
    }
    if (!newest) return false;

    await this.fs.mkdir(dir, { recursive: true });
    if (typeof newest.envelope.records_jsonl === 'string') {
      await writeFileAtomic(this.fs, recordsFile, newest.envelope.records_jsonl);
    }
    if (typeof newest.envelope.schema_json === 'string') {
      const schemaFile = path.join(dir, 'schema.json');
      const exists = await this.fs
        .readFile(schemaFile, 'utf8')
        .then(() => true)
        .catch(() => false);
      if (!exists) await writeFileAtomic(this.fs, schemaFile, newest.envelope.schema_json);
    }
    this.logger.info(`hydrated the journal from refs/notes/${NOTES_REF} at ${newest.revision.slice(0, 7)}`);
    return true;
  }

  /**
   * Publish the journal as a note on the evaluated commit, so `git fetch` can
   * carry the history to another clone. Best effort: a failure never fails a run.
   *
   * @param {{ git: import('./git.js').Git, dir: string, repoId: string }} context
   * @param {string} commitId
   */
  async publishJournal(context, commitId) {
    if (this.config.publish === false) return null;
    const [records, schema] = await Promise.all([
      this.fs.readFile(path.join(context.dir, 'records.jsonl'), 'utf8'),
      this.fs.readFile(path.join(context.dir, 'schema.json'), 'utf8'),
    ]);
    const envelope = {
      version: NOTE_VERSION,
      published_at: new Date().toISOString(),
      repo_id: context.repoId,
      schema_json: schema,
      records_jsonl: records,
    };
    const tmp = path.join(os.tmpdir(), `milestone-note-${randomUUID()}.json`);
    await this.fs.writeFile(tmp, JSON.stringify(envelope));
    try {
      return await context.git.notesAddFile(commitId, NOTES_REF, tmp);
    } finally {
      await this.fs.rm(tmp, { force: true }).catch(() => {});
    }
  }

  /**
   * @param {string} dir
   */
  async readSchema(dir) {
    const file = path.join(dir, 'schema.json');
    let text;
    try {
      text = await this.fs.readFile(file, 'utf8');
    } catch {
      fail(ErrorCode.NOT_INITIALIZED, 'schema.json is missing');
    }
    try {
      return validateSchema(JSON.parse(text));
    } catch (error) {
      if (error instanceof MilestoneError) throw error;
      throw new MilestoneError(ErrorCode.INVALID_SCHEMA, `schema.json is not valid JSON: ${error.message}`);
    }
  }

  cacheMatcher(agent, repoRoot, schema) {
    const key = agentKey(agent);
    if (key) {
      this.matchers.set(key, buildMatcher(schema?.eval_pipeline?.protected_files ?? []));
      this.repoRoots.set(key, repoRoot);
    }
  }

  /**
   * Synchronous protection test used by the Cordis guard.
   *
   * DSH guards allow a call by returning `undefined`, never `null`: the shared
   * pipeline destructures every non-undefined result as a denial.
   *
   * @param {unknown} agent
   * @param {unknown} toolName
   * @param {unknown} args
   * @returns {{ reason: string } | undefined}
   */
  protectionDenial(agent, toolName, args) {
    if (!isDetailTool(String(toolName))) return undefined;
    const key = agentKey(agent);
    if (!key) return undefined;
    const matcher = this.matchers.get(key);
    const repoRoot = this.repoRoots.get(key);
    if (!matcher || !repoRoot) return undefined;
    for (const target of targetsOf(args)) {
      if (isProtected(matcher, repoRoot, target)) {
        return {
          reason: `${String(toolName)} would modify protected baseline file '${target}'. Ask the human to change the baseline instead.`,
        };
      }
    }
    return undefined;
  }

  async listPresets() {
    const { listPresets } = await import('./schema.js');
    return listPresets(this.fs);
  }

  /**
   * Create the project schema, exclude the store from Git and lock a baseline.
   *
   * @param {{ preset: string, projectName?: string, installTemplates?: boolean, overrides?: Record<string, any>, activateProtection?: boolean }} args
   * @param {{ agent: unknown, signal?: AbortSignal }} options
   */
  async initProject(args, { agent }) {
    const context = await this.context(agent);
    const index = context.journal.index();
    if (index.project) {
      fail(ErrorCode.ALREADY_INITIALIZED, 'Milestone is already initialized in this repository', {
        project: index.project.project_name,
        baseline_id: index.baseline?.baseline_id,
      });
    }
    const { definition, presetDir } = await loadPreset(this.fs, args.preset);
    const schema = buildSchema({
      preset: args.preset,
      projectName: args.projectName ?? definition.title ?? args.preset,
      definition,
      overrides: args.overrides ?? {},
    });

    const skippedTemplates = [];
    if (args.installTemplates !== false && definition.templates) {
      for (const [destination, source] of Object.entries(definition.templates)) {
        const target = resolveInside(context.git.root, destination);
        // Never clobber an evaluation script the repository already has.
        const exists = await this.fs.stat(target).then(() => true).catch(() => false);
        if (exists) {
          skippedTemplates.push(destination);
          continue;
        }
        const content = await this.fs.readFile(path.join(presetDir, source), 'utf8');
        await this.fs.mkdir(path.dirname(target), { recursive: true });
        await writeFileAtomic(this.fs, target, content);
      }
    }

    await this.fs.mkdir(context.dir, { recursive: true });
    await writeFileAtomic(this.fs, path.join(context.dir, 'schema.json'), `${JSON.stringify(schema, null, 2)}\n`);
    await this.excludeStore(context.git.root);

    const env = await this.environmentFingerprint(context.git.root, schema);
    const baselineId = `bl_${randomUUID().slice(0, 8)}`;
    const head = await this.headOrNull(context.git);

    await context.journal.append('project.initialized', {
      project_name: schema.project_name,
      preset: schema.preset,
      schema_hash: schemaHash(schema),
      milestone_dir: this.journalDir,
    });
    await context.journal.append('baseline.locked', {
      baseline_id: baselineId,
      schema_hash: schemaHash(schema),
      eval_env_hash: env.hash,
      commit: head,
      protected_files: schema.eval_pipeline.protected_files,
      metric_hashes: metricSignatures(schema),
      changed_metrics: [],
      reason: 'initial baseline',
    });
    this.cacheMatcher(agent, context.git.root, schema);

    return {
      project_name: schema.project_name,
      preset: schema.preset,
      baseline_id: baselineId,
      eval_env_hash: env.hash,
      commit: head,
      metrics: Object.values(metricCatalog(schema)).map((metric) => ({
        name: metric.name,
        label: metric.label,
        unit: metric.unit,
        goal: metric.goal,
        kind: metric.kind,
        category: metric.category,
        categoryLabel: metric.categoryLabel,
      })),
      protected_files: schema.eval_pipeline.protected_files,
      skipped_templates: skippedTemplates,
      template_warning: args.installTemplates === false ? undefined : this.templateWarning(schema),
    };
  }

  /**
   * Lock the current, human-reviewed schema and protected files as a new
   * baseline. Existing records and baseline events stay immutable.
   *
   * @param {{ expectedBaselineId: string, reason: string }} args
   * @param {{ agent: unknown }} options
   */
  async relockBaseline(args, { agent }) {
    const expected = typeof args.expectedBaselineId === 'string' ? args.expectedBaselineId.trim() : '';
    const reason = typeof args.reason === 'string' ? args.reason.trim() : '';
    if (!expected) fail(ErrorCode.INVALID_ARGUMENT, 'expectedBaselineId is required');
    if (reason.length < 8 || reason.length > 2000) {
      fail(ErrorCode.INVALID_ARGUMENT, 'reason must explain the baseline change in 8-2000 characters');
    }
    if (this.activeRuns.size > 0) {
      fail(ErrorCode.INVALID_ARGUMENT, 'Wait for active evaluations to finish before relocking the baseline', {
        run_ids: [...this.activeRuns.keys()],
      });
    }

    const context = await this.context(agent);
    const index = context.journal.index();
    if (!index.project || !index.baseline) fail(ErrorCode.NOT_INITIALIZED, 'Call milestone_init_project first');
    if (index.baseline.baseline_id !== expected) {
      fail(ErrorCode.INVALID_ARGUMENT, 'The active baseline changed; inspect the current project before relocking', {
        expected_baseline_id: expected,
        active_baseline_id: index.baseline.baseline_id,
      });
    }

    // Deliberately read only the existing on-disk state. This operation cannot
    // author extractor rules, constraints, metrics or pipeline commands.
    const schema = await this.readSchema(context.dir);
    const env = await this.environmentFingerprint(context.git.root, schema);
    if (env.hash === index.baseline.eval_env_hash) {
      fail(ErrorCode.INVALID_ARGUMENT, 'The schema and protected files already match the active baseline');
    }

    const baselineId = `bl_${randomUUID().slice(0, 8)}`;
    const head = await this.headOrNull(context.git);
    const metricHashes = metricSignatures(schema);
    // A legacy baseline stored no per-metric signatures, so it cannot claim a diff.
    const changedMetrics = index.baseline.metric_hashes
      ? diffMetrics(index.baseline.metric_hashes, metricHashes)
      : [];
    await context.journal.append('baseline.locked', {
      baseline_id: baselineId,
      previous_baseline_id: index.baseline.baseline_id,
      schema_hash: schemaHash(schema),
      eval_env_hash: env.hash,
      commit: head,
      protected_files: schema.eval_pipeline.protected_files,
      metric_hashes: metricHashes,
      changed_metrics: changedMetrics,
      reason,
    });
    this.cacheMatcher(agent, context.git.root, schema);

    let published = false;
    let publishWarning;
    if (head) {
      published = await this.publishJournal(context, head).then(() => true).catch((error) => {
        publishWarning = `The baseline was locked locally, but Git notes publication failed: ${error.message}`;
        this.logger.warn(publishWarning);
        return false;
      });
    }

    const matcher = buildMatcher(schema.eval_pipeline.protected_files);
    const dirty = await context.git.status();
    const uncommitted = dirty.map((entry) => entry.path)
      .filter((file) => isProtected(matcher, context.git.root, file) && !file.startsWith(`${this.journalDir}/`));
    return {
      previous_baseline_id: index.baseline.baseline_id,
      baseline_id: baselineId,
      previous_eval_env_hash: index.baseline.eval_env_hash,
      eval_env_hash: env.hash,
      schema_hash: schemaHash(schema),
      commit: head,
      protected_files: schema.eval_pipeline.protected_files,
      changed_metrics: changedMetrics,
      metric_hashes: metricHashes,
      uncommitted_protected_files: uncommitted,
      published,
      publish_warning: publishWarning,
      note: 'Existing records keep their original baseline and trust level; only subsequent evaluations use the new baseline.',
    };
  }

  /**
   * Apply reviewed metric additions or replacements, then lock them as a new
   * baseline. The change is staged: earlier records keep the definition they
   * were measured under, so the chart can separate the two segments.
   *
   * @param {{ expectedBaselineId: string, reason: string, overrides: Record<string, any> }} args
   * @param {{ agent: unknown }} options
   */
  async stageMetrics(args, { agent }) {
    const expected = typeof args.expectedBaselineId === 'string' ? args.expectedBaselineId.trim() : '';
    const reason = typeof args.reason === 'string' ? args.reason.trim() : '';
    const overrides = args.overrides && typeof args.overrides === 'object' ? args.overrides : {};
    const supported = ['raw_metrics', 'derived_metrics', 'categories'];
    if (!expected) fail(ErrorCode.INVALID_ARGUMENT, 'expectedBaselineId is required');
    if (reason.length < 8 || reason.length > 2000) {
      fail(ErrorCode.INVALID_ARGUMENT, 'reason must explain the metric change in 8-2000 characters');
    }
    if (!supported.some((kind) => overrides[kind] && typeof overrides[kind] === 'object')) {
      fail(ErrorCode.INVALID_ARGUMENT, 'overrides must add or replace at least one raw_metric, derived_metric or category');
    }

    const context = await this.context(agent);
    const index = context.journal.index();
    if (!index.project || !index.baseline) fail(ErrorCode.NOT_INITIALIZED, 'Call milestone_init_project first');
    if (index.baseline.baseline_id !== expected) {
      fail(ErrorCode.INVALID_ARGUMENT, 'The active baseline changed; inspect the current project before staging metrics', {
        expected_baseline_id: expected,
        active_baseline_id: index.baseline.baseline_id,
      });
    }

    const schema = await this.readSchema(context.dir);
    const next = validateSchema({
      ...schema,
      raw_metrics: { ...schema.raw_metrics, ...(overrides.raw_metrics ?? {}) },
      derived_metrics: { ...schema.derived_metrics, ...(overrides.derived_metrics ?? {}) },
      ...(overrides.categories ? { categories: { ...(schema.categories ?? {}), ...overrides.categories } } : {}),
    });
    const changed = diffMetrics(metricSignatures(schema), metricSignatures(next));
    if (changed.length === 0) {
      fail(ErrorCode.INVALID_ARGUMENT, 'The requested metrics are identical to the current definitions');
    }

    await writeFileAtomic(this.fs, path.join(context.dir, 'schema.json'), `${JSON.stringify(next, null, 2)}\n`);
    const locked = await this.relockBaseline({ expectedBaselineId: expected, reason }, { agent });
    return {
      ...locked,
      changed_metrics: locked.changed_metrics.length > 0 ? locked.changed_metrics : changed,
      staged: true,
      note: 'Earlier records keep the definition they were measured under; only later evaluations use the new definition.',
    };
  }

  templateWarning(schema) {
    const entry = schema.eval_pipeline.args[0];
    if (!entry) return undefined;
    return `Commit the generated pipeline entry point (${entry}) so worktree runs can find it.`;
  }

  /**
   * Hosted evaluation: pin a commit, run the pipeline in an isolated snapshot,
   * extract deterministically, then append one immutable record.
   *
   * @param {{ hypothesis: string, commitMessage?: string, commitPaths?: string[], asyncWorktree?: boolean, timeoutSec?: number }} args
   * @param {{ agent: { id: string }, signal?: AbortSignal }} options
   */
  async runEval(args, { agent, signal }) {
    const sessionId = agent.id;
    const hypothesis = typeof args.hypothesis === 'string' ? args.hypothesis.trim() : '';
    if (hypothesis.length < 8) {
      fail(ErrorCode.INVALID_ARGUMENT, 'hypothesis is required and must describe the design change');
    }
    if (hypothesis.length > 2000) {
      fail(ErrorCode.INVALID_ARGUMENT, 'hypothesis must be shorter than 2000 characters');
    }
    const context = await this.context(agent);
    const index = context.journal.index();
    if (!index.project) fail(ErrorCode.NOT_INITIALIZED, 'Call milestone_init_project first');
    const schema = await this.readSchema(context.dir);
    this.cacheMatcher(agent, context.git.root, schema);

    const runId = `run_${Date.now().toString(36)}_${randomUUID().slice(0, 6)}`;
    // `background` is the default at the tool boundary: the caller must not be
    // blocked by a long pipeline. `asyncWorktree` is the legacy alias.
    const shouldWait = args.background !== true && args.asyncWorktree !== true;
    // A background run must not inherit the tool call's abort signal: that
    // signal is tied to the call, not to the work the run keeps doing.
    const runSignal = shouldWait ? signal : undefined;
    const startedMs = Date.now();
    const promise = this.executeRun({
      runId,
      context,
      index,
      schema,
      hypothesis,
      args,
      agent,
      sessionId,
      signal: runSignal,
    }).catch(async (error) => {
      this.activeRuns.delete(runId);
      // A background failure must be readable: otherwise the run would stay
      // 'running' in the journal forever and a poller would wait on nothing.
      const recorded = context.journal.index().runs.get(runId);
      if (!recorded || recorded.status !== 'failed') {
        await context.journal.append('run.finished', {
          run_id: runId,
          status: 'failed',
          reason: 'RUN_FAILED',
          message: String(error?.message ?? error).slice(0, 500),
          duration_sec: (Date.now() - startedMs) / 1000,
        }).catch(() => {});
      }
      throw error;
    }).finally(() => {
      this.activeRuns.delete(runId);
    });

    this.activeRuns.set(runId, { promise, startedAt: new Date().toISOString() });

    if (shouldWait) {
      const record = await promise;
      return { run_id: runId, status: 'succeeded', record: summarizeRecord(record), summary: recordSummary(record) };
    }
    // Fire and forget: the caller polls with milestone_query_and_branch get_run.
    promise.catch((error) => {
      this.logger.warn(`milestone run ${runId} failed: ${error?.message ?? error}`);
    });
    return {
      run_id: runId,
      status: 'running',
      background: true,
      poll: `Call milestone_query_and_branch with action="get_run" and run_id="${runId}" to read the outcome.`,
      note: 'The evaluation continues without blocking this turn; read the record once the run succeeds.',
    };
  }

  /**
   * @param {{
   *   runId: string,
   *   context: Awaited<ReturnType<MilestoneService['context']>>,
   *   index: ReturnType<Journal['index']>,
   *   schema: Record<string, any>,
   *   hypothesis: string,
   *   args: Record<string, any>,
   *   agent: unknown,
   *   sessionId?: string,
   *   signal?: AbortSignal,
   * }} input
   */
  async executeRun(input) {
    const { runId, context, index, schema, hypothesis, args } = input;
    const { git } = context;
    const startedAt = new Date().toISOString();
    const startedMs = Date.now();

    // 1. Pin the commit. Only explicitly named paths may be committed.
    let commit = await this.requireHead(git);
    const dirty = await git.status();
    if (args.commitPaths && args.commitPaths.length > 0) {
      if (!args.commitMessage) {
        fail(ErrorCode.INVALID_ARGUMENT, 'commitMessage is required when commitPaths are provided');
      }
      const allowed = new Set(dirty.map((entry) => entry.path));
      for (const candidate of args.commitPaths) {
        resolveInside(git.root, candidate);
        if (!allowed.has(candidate)) {
          fail(ErrorCode.INVALID_ARGUMENT, `commitPaths entry '${candidate}' has no pending change`, {
            pending: [...allowed].slice(0, 20),
          });
        }
      }
      commit = await git.commit(args.commitPaths, args.commitMessage);
    }
    const remaining = (await git.status()).filter((entry) => !entry.path.startsWith(`${this.journalDir}/`));

    const preEnv = await this.environmentFingerprint(git.root, schema);
    const runDir = path.join(context.dir, 'runs', runId);
    await this.fs.mkdir(path.join(runDir, 'artifacts'), { recursive: true });

    await context.journal.append('run.started', {
      run_id: runId,
      commit: commit.id,
      hypothesis,
      session_id: input.sessionId,
      use_worktree: schema.eval_pipeline.use_worktree,
      started_at: startedAt,
    });

    const useWorktree = schema.eval_pipeline.use_worktree;
    const useSandboxClone = useWorktree && this.sandboxAvailable;
    const workspace = useWorktree ? path.join(os.tmpdir(), `milestone-${runId}`) : git.root;
    let worktreeCreated = false;
    let cloneCreated = false;
    try {
      if (useWorktree) {
        await this.requireTrackedPipeline(git, schema);
        if (useSandboxClone) {
          await git.addClone(workspace, commit.id);
          cloneCreated = true;
        } else {
          await git.addWorktree(workspace, commit.id);
          worktreeCreated = true;
        }
      }

      await this.cleanBuildOutputs(workspace, schema);
      const execution = await this.runPipeline(workspace, schema, args.timeoutSec, input.signal);

      await writeFileAtomic(this.fs, path.join(runDir, 'stdout.log'), truncate(execution.stdout, this.maxOutput()));
      await writeFileAtomic(this.fs, path.join(runDir, 'stderr.log'), truncate(execution.stderr, this.maxOutput()));

      if (execution.code !== 0) {
        await context.journal.append('run.finished', {
          run_id: runId,
          status: execution.timedOut ? 'failed' : 'failed',
          exit_code: execution.code,
          reason: execution.timedOut ? 'RUN_TIMEOUT' : 'RUN_FAILED',
          stderr_tail: tail(execution.stderr, 1200),
          duration_sec: (Date.now() - startedMs) / 1000,
        });
        fail(
          execution.timedOut ? ErrorCode.RUN_TIMEOUT : ErrorCode.RUN_FAILED,
          execution.timedOut
            ? `Evaluation exceeded ${schema.eval_pipeline.timeout_sec}s and was terminated`
            : `Evaluation exited with code ${execution.code}`,
          { run_id: runId, stderr_tail: tail(execution.stderr, 1200) },
        );
      }

      const postEnv = await this.environmentFingerprint(workspace === git.root ? git.root : workspace, schema);
      const extraction = await this.extractMetrics(workspace, runDir, schema);
      const derived = this.computeDerived(schema, extraction.values);
      const constraints = this.evaluateConstraints(schema, extraction.values, derived.values);

      const reasons = [];
      if (preEnv.hash !== index.baseline?.eval_env_hash) {
        reasons.push({
          code: 'ENV_CHANGED',
          message: 'Protected files, pipeline or schema differ from the locked baseline',
        });
      }
      if (remaining.length > 0) {
        reasons.push({ code: 'DIRTY_WORKTREE', message: `${remaining.length} uncommitted path(s) exist outside the pinned commit` });
      }
      if (postEnv.hash !== preEnv.hash) {
        reasons.push({ code: 'PROTECTED_FILE_TOUCHED', message: 'A protected file changed during the evaluation' });
      }
      if (extraction.warnings.length > 0) {
        reasons.push(...extraction.warnings);
      }
      const trustLevel = reasons.length === 0 ? 'VERIFIED' : 'TAINTED';

      const telemetry = await this.telemetry?.({ sessionId: input.sessionId }).catch(() => null);
      const record = Journal.finalizeRecord({
        record_id: `rec_${randomUUID().slice(0, 12)}`,
        schema_version: schema.schema_version,
        repo_id: context.repoId,
        revision: 1,
        commit: {
          id: commit.id,
          short: shortHash(commit.id),
          parents: commit.parents,
          branch: await git.currentBranch(),
          committed_at: commit.committedAt,
          message: commit.subject || null,
        },
        run: {
          run_id: runId,
          trigger: { kind: 'agent', session_id: input.sessionId ?? null },
          started_at: startedAt,
          finished_at: new Date().toISOString(),
          executor: 'hosted',
          isolation: useSandboxClone ? 'clone' : useWorktree ? 'worktree' : 'in-place',
          sandbox_enforcement: execution.enforcement ?? 'none',
          plugin_version: PLUGIN_VERSION,
        },
        status: 'valid',
        provenance: {
          trust_level: trustLevel,
          baseline_id: index.baseline?.baseline_id ?? null,
          schema_hash: schemaHash(schema),
          eval_env_hash: preEnv.hash,
          env_tampered: preEnv.hash !== index.baseline?.eval_env_hash,
          exit_code: execution.code,
          artifacts: extraction.artifacts,
          warnings: reasons.map((reason) => reason.message),
        },
        telemetry: {
          eval_duration_sec: (Date.now() - startedMs) / 1000,
          ...(telemetry ?? { token_source: 'unavailable' }),
        },
        raw_values: extraction.values,
        computed_values: derived.values,
        constraints_passed: constraints.passed,
        constraint_results: constraints.results,
        agent_notes: { hypothesis, observation: null, observations: [] },
      });

      await context.journal.append('record.committed', { record });
      await context.journal.append('run.finished', {
        run_id: runId,
        status: 'succeeded',
        record_id: record.record_id,
        trust_level: trustLevel,
        duration_sec: (Date.now() - startedMs) / 1000,
      });
      await this.publishJournal(context, record.commit.id).catch((error) => {
        this.logger.warn(`journal publish failed: ${error.message}`);
        return null;
      });
      return record;
    } finally {
      if (worktreeCreated) {
        const removal = await git.removeWorktree(workspace);
        if (removal.code !== 0) {
          this.logger.warn(`milestone could not remove worktree ${workspace}`);
        }
      } else if (cloneCreated) {
        try {
          await this.fs.rm(workspace, { recursive: true, force: true });
        } catch {
          this.logger.warn(`milestone could not remove isolated clone ${workspace}`);
        }
      }
    }
  }

  /**
   * @param {{ recordId?: string, commitHash?: string, observation: string }} args
   */
  async annotate(args) {
    const observation = typeof args.observation === 'string' ? args.observation.trim() : '';
    if (observation.length < 4) {
      fail(ErrorCode.INVALID_ARGUMENT, 'observation is required');
    }
    const agent = args.agent;
    const context = await this.context(agent);
    const index = context.journal.index();
    if (!index.project) fail(ErrorCode.NOT_INITIALIZED, 'Call milestone_init_project first');
    const record = this.findRecord(index, args);
    await context.journal.append('annotation.added', {
      record_id: record.record_id,
      kind: 'observation',
      text: observation.slice(0, 4000),
    });
    const refreshed = context.journal.index();
    const updated = Journal.finalizeRecord(
      refreshed.records.get(record.record_id),
      refreshed.annotations.get(record.record_id) ?? [],
    );
    return { record_id: updated.record_id, agent_notes: updated.agent_notes, record_hash: updated.record_hash };
  }

  /**
   * @param {{ limit?: number, includeTainted?: boolean, metrics?: string[] }} args
   */
  async queryHistory(args, { agent }) {
    const { journal, schema, index, git } = await this.projectState(agent);
    if (!schema) fail(ErrorCode.NOT_INITIALIZED, 'Call milestone_init_project first');
    const limit = clamp(args.limit ?? 20, 1, 100);
    const records = [...index.records.values()]
      .filter((record) => args.includeTainted === true || record.provenance?.trust_level !== 'TAINTED')
      .sort((a, b) => String(a.commit.committed_at).localeCompare(String(b.commit.committed_at)))
      .map((record) => summarizeRecord(record, index.annotations.get(record.record_id) ?? [], args.metrics, schema));
    return {
      project: schema.project_name,
      baseline_id: index.baseline?.baseline_id ?? null,
      head: await this.headOrNull(git),
      total: index.records.size,
      returned: Math.min(limit, records.length),
      records: records.slice(-limit),
      metric_epochs: (index.baselines ?? []).map((entry) => ({
        baseline_id: entry.baseline_id,
        changed_metrics: entry.changed_metrics ?? [],
        reason: entry.reason ?? null,
      })),
      warnings: journal.warnings,
    };
  }

  /**
   * @param {{ objectives?: { metric: string, goal?: string }[], includeTainted?: boolean, ignoreConstraints?: boolean }} args
   */
  async queryPareto(args, { agent }) {
    const { schema, index } = await this.projectState(agent);
    if (!schema) fail(ErrorCode.NOT_INITIALIZED, 'Call milestone_init_project first');
    const catalog = metricCatalog(schema);
    const objectives = normalizeObjectives(args.objectives, catalog);
    const records = [...index.records.values()].map(record => summarizeRecord(record, [], undefined, schema));
    const result = rankRecords(records, objectives, args);
    const byId = new Map(records.map(record => [record.record_id, record]));
    return {
      project: schema.project_name,
      objectives,
      baseline_id: index.baseline?.baseline_id ?? null,
      ...result,
      frontier: result.frontier.map(id => byId.get(id)),
      note: 'Hard-constraint failures and tainted records stay out of the frontier by default.',
    };
  }

  /**
   * Resolve ownership before computing session telemetry and the scoped frontier.
   * Bound the displayed history after cumulative telemetry has seen every record.
   *
   * @param {{ agent: { id: string }, scope?: 'repo' | 'session' }} input
   */
  async panelSnapshot({ agent, scope = 'repo' }) {
    const { git, index, schema } = await this.projectState(agent);
    if (!schema) {
      return { ok: true, initialized: false, scope, repo: git.root, records: [], frontier: [], sessions: [] };
    }
    const notes = index.annotations;
    const currentSessionId = agent?.id ?? null;
    const timelines = new Map();
    const inScope = owner => scope === 'repo' || (Boolean(currentSessionId) && owner === currentSessionId);
    const history = [...index.records.values()]
      .filter(record => inScope(record.run?.trigger?.session_id))
      .sort((a, b) => String(a.commit.committed_at).localeCompare(String(b.commit.committed_at)))
      .map(record => summarizeRecord(record, notes.get(record.record_id) ?? [], undefined, schema));
    const backfilled = [];
    for (const record of history) {
      const sessionId = record.session_id;
      if (!sessionId || (Number.isFinite(record.telemetry?.turns) && Number.isFinite(record.telemetry?.tokens))) {
        backfilled.push(record);
        continue;
      }
      if (!timelines.has(sessionId)) {
        timelines.set(sessionId, await this.timelineForSession(sessionId, currentSessionId));
      }
      backfilled.push(this.withSessionTelemetry(record, timelines.get(sessionId)));
    }
    const records = withTelemetryTotals(backfilled).slice(-60);
    const sessions = this.describeSessions(records);
    const objectives = normalizeObjectives(undefined, metricCatalog(schema));
    const pareto = rankRecords(history, objectives);
    return {
      ok: true,
      initialized: true,
      repo: git.root,
      project: schema.project_name,
      preset: schema.preset,
      baseline_id: index.baseline?.baseline_id ?? null,
      head: await this.headOrNull(git),
      metrics: Object.values(metricCatalog(schema)),
      protected_files: schema.eval_pipeline.protected_files,
      // One entry per locked baseline: the chart separates metric definitions
      // that are not comparable instead of joining them into one line.
      metric_epochs: (index.baselines ?? []).map((entry) => ({
        baseline_id: entry.baseline_id,
        previous_baseline_id: entry.previous_baseline_id ?? null,
        locked_at: entry.lockedAt ?? null,
        reason: entry.reason ?? null,
        metric_hashes: entry.metric_hashes ?? null,
        changed_metrics: entry.changed_metrics ?? [],
      })),
      records,
      scope,
      sessions,
      frontier: pareto.frontier,
      objectives,
      excluded: pareto.excluded.slice(0, 20),
      active_runs: [...index.runs.values()]
        .filter(run => run.status === 'running' && inScope(run.session_id))
        .map(run => ({ run_id: run.run_id, started_at: run.started_at, session_id: run.session_id ?? null })),
    };
  }

  /**
   * Cumulative samples for one Session: the live log when this process still
   * holds it, otherwise the persisted log read through `sessionEvents`.
   *
   * @param {string} sessionId
   * @param {string | null} currentSessionId
   */
  async timelineForSession(sessionId, currentSessionId) {
    if (sessionId === currentSessionId && this.sessionTimeline) {
      try {
        const live = this.sessionTimeline(sessionId);
        if (live) return live;
      } catch {
        // fall through to the persisted read
      }
    }
    if (!this.sessionEvents) return null;
    try {
      const plain = await this.sessionEvents(sessionId);
      return plain ? sessionSamples(plain) : null;
    } catch {
      return null;
    }
  }

  /**
   * Per-Session summary for the panel legend: one entry per originating Session.
   *
   * @param {readonly any[]} records
   */
  describeSessions(records) {
    const seen = new Map();
    for (const record of records) {
      const id = record.session_id;
      if (!id) continue;
      const entry = seen.get(id) ?? { id, short: String(id).slice(-8), records: 0, telemetry: false };
      entry.records += 1;
      if (Number.isFinite(record.telemetry?.turns)) entry.telemetry = true;
      seen.set(id, entry);
    }
    return [...seen.values()];
  }

  /**
   * Fill in turns/tokens/elapsed for a record that predates telemetry capture,
   * using what the Session knew at the recorded commit time. Records written
   * with telemetry keep their own snapshot: it is the authoritative value.
   *
   * @param {any} record
   * @param {readonly { at: number, turns: number, tokens: number, elapsed_ms: number | null }[] | null} timeline
   */
  withSessionTelemetry(record, timeline) {
    if (!record) return record;
    const known = record.telemetry;
    if (known && Number.isFinite(known.turns) && Number.isFinite(known.tokens)) return record;
    if (!timeline || timeline.length === 0) return record;
    const committedAt = Date.parse(record.committed_at);
    if (!Number.isFinite(committedAt)) return record;
    const sample = sampleAt(timeline, committedAt);
    if (!sample) return record;
    return {
      ...record,
      telemetry: {
        ...(known ?? {}),
        turns: sample.turns,
        tokens: sample.tokens,
        elapsed_ms: sample.elapsed_ms,
        token_source: 'session-log',
      },
    };
  }

  /** @param {{ runId: string }} args */
  async getRun(args, { agent }) {
    const { index } = await this.projectState(agent);
    const run = index.runs.get(args.runId);
    if (!run) {
      // The run is registered in memory before its first journal event, so an
      // immediate poll must report it instead of RUN_NOT_FOUND.
      const active = this.activeRuns.get(args.runId);
      if (active) return { run_id: args.runId, status: 'running', active: true, started_at: active.startedAt };
      fail(ErrorCode.RUN_NOT_FOUND, `Unknown run '${args.runId}'`, { known: [...index.runs.keys()].slice(-10) });
    }
    const active = this.activeRuns.has(args.runId);
    // A succeeded run answers with its record, so one poll is enough.
    const stored = run.record_id ? index.records.get(run.record_id) : null;
    return {
      ...run,
      active,
      ...(stored ? { record: summarizeRecord(stored, index.annotations.get(stored.record_id) ?? []) } : {}),
    };
  }

  /**
   * @param {{ recordId?: string, commitHash?: string, branchName: string, directory?: string }} args
   * @param {{ agent: unknown }} options
   */
  async branchFrom(args, { agent }) {
    const { schema, index, git } = await this.projectState(agent);
    if (!schema) fail(ErrorCode.NOT_INITIALIZED, 'Call milestone_init_project first');
    if (typeof args.branchName !== 'string' || !/^[A-Za-z0-9._\/-]{3,80}$/.test(args.branchName)) {
      fail(ErrorCode.INVALID_ARGUMENT, 'branchName must be 3-80 characters of letters, digits, dot, slash, dash or underscore');
    }
    const record = this.findRecord(index, args);
    const directory = args.directory
      ? resolveInside(path.dirname(git.root), args.directory)
      : path.join(path.dirname(git.root), `${path.basename(git.root)}-milestone-${args.branchName.replaceAll('/', '-')}`);
    try {
      await this.fs.access(directory);
      fail(ErrorCode.BRANCH_FAILED, `Directory already exists: ${directory}`);
    } catch (error) {
      if (error instanceof MilestoneError) throw error;
    }
    const created = await git.branchWorktree(args.branchName, directory, record.commit.id);
    return {
      ...created,
      commit: record.commit.id,
      source_record: record.record_id,
      hint: 'Open a new DSH Session in that directory to continue from this milestone.',
    };
  }

  // ---------------------------------------------------------------- internals

  findRecord(index, { recordId, commitHash }) {
    if (recordId) {
      const record = index.records.get(recordId);
      if (!record) fail(ErrorCode.INVALID_ARGUMENT, `Unknown record '${recordId}'`);
      return record;
    }
    if (commitHash) {
      const matches = [...index.records.values()].filter(
        (record) => record.commit.id === commitHash || record.commit.short === commitHash || record.commit.id.startsWith(commitHash),
      );
      if (matches.length === 0) fail(ErrorCode.INVALID_ARGUMENT, `No record for commit '${commitHash}'`);
      return matches[matches.length - 1];
    }
    fail(ErrorCode.INVALID_ARGUMENT, 'Provide recordId or commitHash');
  }

  async headOrNull(git) {
    const result = await git.run(['rev-parse', '--verify', 'HEAD'], { allowFailure: true });
    return result.code === 0 ? result.stdout.trim() : null;
  }

  async requireHead(git) {
    const head = await this.headOrNull(git);
    if (!head) {
      fail(ErrorCode.NOT_GIT_REPO, 'The repository has no commit yet', {
        hint: 'Create an initial commit before running a hosted evaluation',
      });
    }
    return git.sequenceInfo(head);
  }

  /**
   * A worktree checkout contains only tracked files, so the pipeline entry
   * point must be committed or the run would silently fail.
   */
  async requireTrackedPipeline(git, schema) {
    const entry = schema.eval_pipeline.args[0];
    if (!entry) return;
    const tracked = await git.isTracked(entry);
    if (!tracked) {
      fail(ErrorCode.PIPELINE_NOT_TRACKED, `Pipeline entry '${entry}' is not tracked by Git`, {
        hint: 'Commit the evaluation script, or set eval_pipeline.use_worktree to false',
      });
    }
  }

  async cleanBuildOutputs(workspace, schema) {
    for (const relative of schema.eval_pipeline.clean) {
      const target = resolveInside(workspace, relative);
      if (!(await isContained(this.fs, workspace, target))) {
        fail(ErrorCode.EVIDENCE_ESCAPE, `Refusing to clean outside the workspace: ${relative}`);
      }
      await this.fs.rm(target, { recursive: true, force: true });
    }
  }

  async runPipeline(workspace, schema, timeoutOverride, signal) {
    const pipeline = schema.eval_pipeline;
    const cwd = resolveInside(workspace, pipeline.cwd);
    const timeoutMs = Math.round(clamp(timeoutOverride ?? pipeline.timeout_sec, 1, 86_400) * 1000);
    const started = Date.now();
    let result;
    try {
      result = await this.exec([pipeline.executable, ...pipeline.args], { cwd, timeoutMs, signal, confine: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new MilestoneError(
        /ENOENT|not found|resolve/i.test(message) ? ErrorCode.EXECUTABLE_NOT_FOUND : ErrorCode.RUN_FAILED,
        `Could not start '${pipeline.executable}': ${message}`,
      );
    }
    return {
      code: result.code,
      stdout: result.stdout,
      stderr: result.stderr,
      timedOut: result.timedOut === true,
      enforcement: result.enforcement,
      durationSec: (Date.now() - started) / 1000,
    };
  }

  /**
   * @param {string} workspace
   * @param {string} runDir
   * @param {Record<string, any>} schema
   */
  async extractMetrics(workspace, runDir, schema) {
    /** @type {Record<string, number | null>} */
    const values = {};
    /** @type {Record<string, string>} */
    const artifactHashes = {};
    /** @type {{ path: string, sha256: string, bytes: number, location?: Record<string, unknown> }[]} */
    const artifacts = [];
    /** @type {{ code: string, message: string }[]} */
    const warnings = [];
    const copied = new Map();

    for (const [name, metric] of Object.entries(schema.raw_metrics)) {
      const extractor = metric.extractor;
      const source = resolveInside(workspace, extractor.source_file);
      if (!(await isContained(this.fs, workspace, source))) {
        fail(ErrorCode.EVIDENCE_ESCAPE, `Extractor source escapes the workspace: ${extractor.source_file}`);
      }
      let text;
      try {
        text = await readArtifact(this.fs, source, this.config.maxArtifactBytes ?? 2 * 1024 * 1024);
      } catch (error) {
        if (error instanceof MilestoneError && error.code !== ErrorCode.EXTRACT_FAILED) {
          throw new MilestoneError(error.code, `${name}: ${error.message}`, {
            metric: name,
            source_file: extractor.source_file,
            ...error.details,
          });
        }
        // Missing or oversized artefact: keep the record, but mark it tainted
        // through the warning list rather than silently reporting a value.
        values[name] = null;
        warnings.push({
          code: 'METRIC_MISSING',
          message: `${name}: ${error instanceof Error ? error.message : String(error)} (${extractor.source_file})`,
        });
        continue;
      }
      let extracted;
      try {
        extracted = runExtractor(extractor, text);
      } catch (error) {
        if (error instanceof MilestoneError) {
          values[name] = null;
          warnings.push({ code: 'METRIC_MISSING', message: `${name}: ${error.message}` });
          continue;
        }
        throw error;
      }
      try {
        values[name] = coerceValue(extracted.raw, extractor.dtype);
      } catch (error) {
        values[name] = null;
        warnings.push({ code: 'METRIC_INVALID', message: error.message });
        continue;
      }

      if (!copied.has(extractor.source_file)) {
        const destination = path.join(runDir, 'artifacts', extractor.source_file);
        await this.fs.mkdir(path.dirname(destination), { recursive: true });
        await this.fs.copyFile(source, destination);
        const buffer = await this.fs.readFile(destination);
        const hash = sha256(buffer.toString('utf8'));
        copied.set(extractor.source_file, hash);
        artifactHashes[extractor.source_file] = hash;
        artifacts.push({ path: extractor.source_file, sha256: hash, bytes: buffer.byteLength });
      }
      const artifact = artifacts.find((entry) => entry.path === extractor.source_file);
      if (artifact) {
        artifact.location = artifact.location ?? {};
        artifact.location[name] = extracted.location;
      }
    }

    return { values, artifacts, artifactHashes, warnings };
  }

  computeDerived(schema, rawValues) {
    return { values: derivedValues(schema, rawValues) };
  }

  evaluateConstraints(schema, rawValues, derivedValues) {
    const lookup = (name) => (Object.hasOwn(rawValues, name) ? rawValues[name] : derivedValues[name]);
    const results = schema.constraints.map((constraint) => {
      const compiled = constraint.__compiled ?? (constraint.__compiled = compileExpression(constraint.expr));
      const value = evaluateExpression(compiled, lookup);
      const passed = value === null ? null : Boolean(value);
      return {
        id: constraint.id,
        expr: constraint.expr,
        severity: constraint.severity,
        description: constraint.description,
        passed,
      };
    });
    const passed = results.every((result) => result.severity !== 'hard' || result.passed === true);
    return { passed, results };
  }

  /**
   * Content fingerprint of everything that must stay identical between runs.
   *
   * @param {string} root
   * @param {Record<string, any>} schema
   */
  async environmentFingerprint(root, schema) {
    const entries = [];
    for (const relative of [...schema.eval_pipeline.protected_files].sort()) {
      const isGlob = /[*?[\]]/.test(relative);
      if (isGlob) {
        const files = await this.expandGlob(root, relative);
        for (const file of files) entries.push({ path: path.relative(root, file).replaceAll('\\', '/'), hash: await this.hashFile(file) });
        continue;
      }
      const target = resolveInside(root, relative);
      let hash = 'absent';
      try {
        hash = await this.hashFile(target);
      } catch {
        hash = 'absent';
      }
      entries.push({ path: relative, hash });
    }
    const payload = {
      executable: schema.eval_pipeline.executable,
      args: schema.eval_pipeline.args,
      protected: entries,
      schema_hash: schemaHash(schema),
    };
    return { hash: sha256(canonicalJson(payload)), entries };
  }

  async hashFile(file) {
    const buffer = await this.fs.readFile(file);
    return sha256(buffer.toString('utf8'));
  }

  /** Very small `dir/**` expansion; deeper globs are refused. */
  async expandGlob(root, pattern) {
    const prefix = pattern.replace(/\/\*\*$/, '').replace(/\/\*$/, '');
    const base = resolveInside(root, prefix);
    /** @type {string[]} */
    const files = [];
    const walk = async (directory) => {
      let entries;
      try {
        entries = await this.fs.readdir(directory, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        const full = path.join(directory, entry.name);
        if (entry.isDirectory()) await walk(full);
        else if (entry.isFile()) files.push(full);
      }
    };
    const stat = await this.fs.stat(base).catch(() => null);
    if (stat?.isFile()) return [base];
    await walk(base);
    return files.sort();
  }

  async excludeStore(repoRoot) {
    const excludeFile = path.join(repoRoot, '.git', 'info', 'exclude');
    const line = `${this.journalDir.replace(/^\.\//, '').replace(/\/+$/, '')}/`;
    let current = '';
    try {
      current = await this.fs.readFile(excludeFile, 'utf8');
    } catch {
      current = '';
    }
    if (current.split('\n').some((entry) => entry.trim() === line)) return;
    await this.fs.mkdir(path.dirname(excludeFile), { recursive: true });
    await this.fs.appendFile(excludeFile, `${current.endsWith('\n') || current === '' ? '' : '\n'}${line}\n`, 'utf8');
  }

  maxOutput() {
    return this.config.maxOutputBytes ?? 262_144;
  }
}

function agentKey(agent) {
  const id = /** @type {{ id?: unknown }} */ (agent)?.id;
  return typeof id === 'string' ? id : null;
}

function clamp(value, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return min;
  return Math.min(Math.max(number, min), max);
}

function tail(text, max) {
  if (typeof text !== 'string') return '';
  return text.length <= max ? text : text.slice(-max);
}

/**
 * Re-evaluate every derived metric from stored raw values. A derived metric is
 * paper arithmetic over measurements, so a formula change applies to history
 * without re-running the pipeline.
 *
 * @param {Record<string, any>} schema
 * @param {Record<string, any>} rawValues
 * @returns {Record<string, number | null>}
 */
export function derivedValues(schema, rawValues) {
  /** @type {Record<string, number | null>} */
  const values = {};
  const lookup = (name) => {
    if (Object.hasOwn(rawValues, name)) return rawValues[name];
    if (Object.hasOwn(values, name)) return values[name];
    return undefined;
  };
  for (const [name, metric] of Object.entries(schema?.derived_metrics ?? {})) {
    const compiled = metric.__compiled ?? (metric.__compiled = compileExpression(metric.expr));
    const value = evaluateExpression(compiled, lookup);
    values[name] = typeof value === 'number' ? value : null;
  }
  return values;
}

/**
 * Projection values for one record: stored raw measurements, derived metrics
 * recomputed under the current schema, and the names that changed.
 *
 * @param {Record<string, any>} record
 * @param {Record<string, any> | null} [schema]
 */
export function valuesFor(record, schema) {
  const raw = record?.raw_values ?? {};
  const stored = record?.computed_values ?? {};
  const merged = { ...raw, ...stored };
  if (!schema) return { values: merged, recomputed: [] };
  const recomputed = [];
  for (const [name, value] of Object.entries(derivedValues(schema, raw))) {
    if (value === null || value === undefined) continue;
    merged[name] = value;
    if (stored[name] !== value) recomputed.push(name);
  }
  return { values: merged, recomputed };
}

function allValues(record) {
  return { ...(record.raw_values ?? {}), ...(record.computed_values ?? {}) };
}

/**
 * @param {Record<string, any>[] | undefined} objectives
 * @param {Record<string, any>} catalog
 */
function normalizeObjectives(objectives, catalog) {
  const fallback = Object.values(catalog)
    .filter((metric) => metric.goal !== 'none')
    .slice(0, 2);
  const chosen = objectives && objectives.length > 0
    ? objectives
    : fallback.map((metric) => ({ metric: metric.name }));
  if (chosen.length === 0) {
    fail(ErrorCode.INVALID_ARGUMENT, 'No objectives: this project has no metric with minimize or maximize');
  }
  return chosen.map((objective) => {
    const metric = catalog[objective.metric];
    if (!metric) {
      fail(ErrorCode.INVALID_ARGUMENT, `Unknown objective '${objective.metric}'`, { available: Object.keys(catalog) });
    }
    const goal = objective.goal ?? (metric.goal === 'none' ? 'minimize' : metric.goal);
    if (goal !== 'minimize' && goal !== 'maximize') {
      fail(ErrorCode.INVALID_ARGUMENT, `Objective '${metric.name}' needs a minimize or maximize goal`);
    }
    return { metric: metric.name, goal, label: metric.label, unit: metric.unit };
  });
}

/**
 * Comparable signature of one metric definition. The compiled cache holds
 * functions, so it is stripped before hashing.
 *
 * @param {Record<string, any>} schema
 * @returns {Record<string, string>}
 */
export function metricSignatures(schema) {
  const signature = (kind, metric) => {
    const { __compiled: _ignored, ...rest } = metric ?? {};
    return sha256(canonicalJson({ kind, ...rest }));
  };
  const map = {};
  for (const [name, metric] of Object.entries(schema?.raw_metrics ?? {})) map[name] = signature('raw', metric);
  for (const [name, metric] of Object.entries(schema?.derived_metrics ?? {})) map[name] = signature('derived', metric);
  return map;
}

/**
 * Metrics whose definition differs between two signature maps.
 *
 * @param {Record<string, string> | undefined} before
 * @param {Record<string, string>} after
 */
export function diffMetrics(before, after) {
  const changes = [];
  for (const [name, hash] of Object.entries(after ?? {})) {
    const previous = before?.[name];
    if (!previous) changes.push({ name, change: 'added', before: null, after: hash });
    else if (previous !== hash) changes.push({ name, change: 'modified', before: previous, after: hash });
  }
  for (const [name, hash] of Object.entries(before ?? {})) {
    if (!(name in (after ?? {}))) changes.push({ name, change: 'removed', before: hash, after: null });
  }
  return changes.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Compact, model-facing projection of one record.
 *
 * @param {Record<string, any>} record
 * @param {Record<string, any>[]} [notes]
 * @param {string[]} [metrics]
 */
export function summarizeRecord(record, notes = [], metrics, schema) {
  if (!record) return null;
  const finalized = Journal.finalizeRecord(record, notes);
  const { values: all, recomputed } = valuesFor(finalized, schema);
  const selected = metrics && metrics.length > 0
    ? Object.fromEntries(Object.entries(all).filter(([name]) => metrics.includes(name)))
    : all;
  return {
    derived_recomputed: recomputed,
    record_id: finalized.record_id,
    session_id: finalized.run?.trigger?.session_id ?? null,
    commit: finalized.commit.short,
    commit_id: finalized.commit.id,
    parents: finalized.commit.parents ?? [],
    commit_message: finalized.commit.message ?? null,
    branch: finalized.commit.branch,
    committed_at: finalized.commit.committed_at,
    evaluated_at: finalized.run.finished_at ?? null,
    baseline_id: finalized.provenance.baseline_id ?? null,
    schema_hash: finalized.provenance.schema_hash ?? null,
    trust_level: finalized.provenance.trust_level,
    warnings: finalized.provenance.warnings ?? [],
    isolation: finalized.run.isolation,
    sandbox_enforcement: finalized.run.sandbox_enforcement,
    constraints_passed: finalized.constraints_passed,
    failed_constraints: (finalized.constraint_results ?? []).filter((entry) => entry.passed !== true).map((entry) => entry.id),
    values: selected,
    telemetry: finalized.telemetry ?? null,
    hypothesis: finalized.agent_notes.hypothesis,
    observation: finalized.agent_notes.observation,
    record_hash: finalized.record_hash,
  };
}

function recordSummary(record) {
  const failed = (record.constraint_results ?? []).filter((entry) => entry.passed !== true).map((entry) => entry.id);
  const values = Object.entries(allValues(record))
    .map(([name, value]) => `${name}=${value === null ? 'n/a' : value}`)
    .join(', ');
  const lines = [
    `commit ${record.commit.short} on ${record.commit.branch ?? '(detached)'} → ${record.provenance.trust_level}`,
    `values: ${values || '(none)'}`,
    `constraints: ${failed.length === 0 ? 'all passed' : `failed ${failed.join(', ')}`}`,
    `isolation: ${record.run.isolation} (sandbox enforcement: ${record.run.sandbox_enforcement})`,
  ];
  if (record.provenance.warnings.length > 0) lines.push(`warnings: ${record.provenance.warnings.join('; ')}`);
  return lines.join('\n');
}
