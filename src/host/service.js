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
import { compileAll, compileExpression, evaluateExpression } from './formula.js';
import { canonicalJson, isContained, resolveInside, sha256, sha256Bytes, shortHash, truncate, writeFileAtomic } from './fsutil.js';
import { Git } from './git.js';
import { Journal, journalStamp } from './journal.js';
import { buildMatcher, isDetailTool, isProtected, targetsOf } from './protection.js';
import { buildSchema, loadPreset, metricCatalog, schemaHash, validateSchema } from './schema.js';
import { sampleAt, sessionSamples } from './telemetry.js';

const PLUGIN_VERSION = '0.1.3';
const JOURNAL_DIR = '.dsh/milestone';
/** Sidecar ref that carries the journal to every clone of the repository. */
const NOTES_REF = 'milestone';
const NOTE_VERSION = 1;
const SESSION_COUNTERS = ['turns', 'steps', 'tokens'];
const hasSessionCounters = (telemetry) => SESSION_COUNTERS.every(field => Number.isFinite(telemetry?.[field]));


export class MilestoneService {
  /**
   * @param {{
   *   fs: import('node:fs/promises'),
   *   exec: import('./git.js').ExecFn,
   *   config: Record<string, any>,
   *   logger?: { info: (message: string) => void, warn: (message: string) => void },
   *   resolveWorkingDirectory: (agent: unknown) => Promise<string>,
   *   telemetry?: (input: { sessionId?: string }) => Promise<Record<string, unknown> | null>,
   *   sessionTimeline?: (sessionId?: string) => readonly { at: number, turns: number, steps: number, tokens: number, elapsed_ms: number | null }[] | null,
   *   sessionEvents?: (sessionId: string) => Promise<{ createdAt: number, events: readonly any[] } | null>,
   *   confirmGovernance?: (request: {
   *     kind: 'relock_baseline' | 'stage_metrics',
   *     agent: unknown,
   *     callId?: string,
   *     signal?: AbortSignal,
   *     reason: string,
   *     summary: { en: string, zh: string },
   *     detail: string,
   *   }) => Promise<{ approved: boolean, reason?: string }>,
   * }} options
   */
  constructor({ fs, exec, config, logger, resolveWorkingDirectory, telemetry, sessionTimeline, sessionEvents, confirmGovernance }) {
    this.fs = fs;
    this.exec = exec;
    this.sandboxAvailable = exec.sandboxAvailable === true;
    this.config = config ?? {};
    this.logger = logger ?? { info: () => {}, warn: () => {} };
    this.resolveWorkingDirectory = resolveWorkingDirectory;
    this.telemetry = telemetry;
    this.sessionTimeline = sessionTimeline;
    this.sessionEvents = sessionEvents;
    this.confirmGovernance = confirmGovernance;
    /** @type {Map<string, { promise: Promise<unknown>, startedAt: string }>} */
    this.activeRuns = new Map();
    /** @type {Map<string, import('./protection.js').ProtectedMatcher>} */
    this.matchers = new Map();
    /** @type {Map<string, import('./protection.js').ProtectedMatcher>} */
    this.repoMatchers = new Map();
    /** @type {Map<string, string>} */
    this.repoRoots = new Map();
    /** @type {Set<string>} */
    this.nonGitAgents = new Set();
    /** @type {Map<string, Journal>} */
    this.journals = new Map();
    /** @type {Map<string, Promise<Journal>>} */
    this.journalOpens = new Map();
    /** @type {Map<string, Promise<unknown>>} */
    this.repoLocks = new Map();
  }

  get journalDir() {
    return this.config.milestoneDir ?? JOURNAL_DIR;
  }

  /**
   * Serialize repository-mutating critical sections (init, commit pinning,
   * baseline relocking, note publication) per Git root.
   *
   * @template T
   * @param {string} repoRoot
   * @param {() => Promise<T>} task
   * @returns {Promise<T>}
   */
  withRepoLock(repoRoot, task) {
    const key = path.resolve(repoRoot);
    const previous = this.repoLocks.get(key) ?? Promise.resolve();
    const next = previous.then(task, task);
    const tracked = next.catch(() => undefined).finally(() => {
      if (this.repoLocks.get(key) === tracked) this.repoLocks.delete(key);
    });
    this.repoLocks.set(key, tracked);
    return next;
  }

  /**
   * Run ids of evaluations still in flight for one repository. Pinning a commit
   * and rewriting rules are mutually exclusive, so both `relockBaseline` and
   * `stageMetrics` refuse while a run of the same repository is active.
   *
   * @param {string} repoRoot
   * @returns {string[]}
   */
  activeRunIdsFor(repoRoot) {
    const key = path.resolve(repoRoot);
    const ids = [];
    for (const [runId, run] of this.activeRuns) {
      // An entry without a recorded root predates scoping or was registered by a
      // caller that could not resolve one; treat it as blocking everything.
      if (run.repoRoot === undefined || run.repoRoot === key) ids.push(runId);
    }
    return ids;
  }

  /**
   * Share both recovery and opening so concurrent readers cannot restore over
   * one another. Reload if the journal on disk no longer matches the cache.
   *
   * @param {Git} git
   * @param {string} dir
   * @param {string} repoId
   */
  async openJournal(git, dir, repoId) {
    const key = path.resolve(dir);
    const pending = this.journalOpens.get(key);
    if (pending) return pending;

    const opening = (async () => {
      const recordsFile = path.join(dir, 'records.jsonl');
      const cached = this.journals.get(key);
      let stamp;
      let chain;
      do {
        chain = cached?.chain;
        await chain;
        stamp = await journalStamp(this.fs, recordsFile);
      } while (chain !== cached?.chain);
      if (cached?.repoId === repoId && stamp === cached.fileStamp && (stamp !== null || cached.events.length === 0)) {
        if (cached.events.length > 0) return cached;
        if (!(await this.hydrateFromNotes(git, dir).catch(() => false))) return cached;
      } else {
        await this.hydrateFromNotes(git, dir).catch(() => {});
      }
      const journal = await Journal.open({ fs: this.fs, dir, repoId });
      this.journals.set(key, journal);
      return journal;
    })().finally(() => {
      if (this.journalOpens.get(key) === opening) this.journalOpens.delete(key);
    });
    this.journalOpens.set(key, opening);
    return opening;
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
    const key = agentKey(agent);
    let git;
    try {
      git = await Git.discover(this.exec, cwd);
    } catch (error) {
      if (key) this.nonGitAgents.add(key);
      throw error;
    }
    if (key) this.nonGitAgents.delete(key);
    const repoId = await git.repoId();
    const dir = path.join(git.root, this.journalDir);
    const journal = await this.openJournal(git, dir, repoId);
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
    const matcher = buildMatcher(schema?.eval_pipeline?.protected_files ?? []);
    const normalizedRoot = path.resolve(repoRoot);
    this.repoMatchers.set(normalizedRoot, matcher);
    const key = agentKey(agent);
    if (key) {
      this.matchers.set(key, matcher);
      this.repoRoots.set(key, normalizedRoot);
      this.nonGitAgents.delete(key);
    }
  }

  /** Release per-Session caches when an Agent is disposed. */
  forgetAgent(agent) {
    const key = agentKey(agent);
    if (!key) return;
    this.matchers.delete(key);
    this.repoRoots.delete(key);
    this.nonGitAgents.delete(key);
  }

  /**
   * Whether the Milestone system-prompt loop guidance applies to `scope`.
   * Sessions known to sit outside any Git repository are spared the prompt.
   */
  shouldInjectPrompt(scope) {
    const key = agentKey(scope);
    if (!key) return true;
    return !this.nonGitAgents.has(key);
  }

  /**
   * Synchronous protection test used by the Cordis guard.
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
    const repoRoot = this.repoRoots.get(key);
    const matcher = (repoRoot && this.repoMatchers.get(repoRoot)) || this.matchers.get(key);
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
    const outerContext = await this.context(agent);
    return this.withRepoLock(outerContext.git.root, async () => {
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
        governance: { tier: 'initial', actor: 'system', approval: 'autonomous' },
        reason: 'initial baseline',
      });
      this.cacheMatcher(agent, context.git.root, schema);

      const entry = pipelineEntry(schema.eval_pipeline);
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
          ...(metric.raw_deps ? { raw_deps: metric.raw_deps } : {}),
        })),
        protected_files: schema.eval_pipeline.protected_files,
        skipped_templates: skippedTemplates,
        ...(args.installTemplates !== false && entry && Object.hasOwn(definition.templates ?? {}, entry)
          && !skippedTemplates.includes(entry) ? {
            template_warning: `Commit the generated pipeline entry point (${entry}) so worktree runs can find it.`,
          } : {}),
      };
    });
  }

  /**
   * Ask the human through the configured Host approval / question seam when an
   * Agent requests a destructive rule mutation after verified runs exist, or
   * requests adopting protected-file changes via `relockBaseline`.
   */
  async requireGovernanceApproval({ kind, agent, callId, signal, reason, summary, detail, contextDetails }) {
    if (!this.confirmGovernance) {
      fail(
        ErrorCode.APPROVAL_REQUIRED,
        `Human approval is required to ${kind === 'relock_baseline' ? 'relock the baseline' : 'redefine existing metrics or constraints'}, and no approval channel is available in this session.`,
        contextDetails,
      );
    }
    const decision = await this.confirmGovernance({ kind, agent, callId, signal, reason, summary, detail });
    if (!decision?.approved) {
      fail(
        ErrorCode.APPROVAL_REQUIRED,
        decision?.reason || `The human did not approve ${kind}. Existing baseline rules remain in effect.`,
        contextDetails,
      );
    }
    return decision;
  }

  /**
   * Lock the current schema and protected files as a new baseline. Existing
   * records and baseline events stay immutable.
   *
   * @param {{ expectedBaselineId: string, reason: string, editableTests?: boolean }} args
   * @param {{ agent: unknown, actor?: 'agent' | 'human' | 'system', callId?: string, signal?: AbortSignal, governanceOverride?: Record<string, any> }} options
   */
  async relockBaseline(args, options = {}) {
    // Reject a malformed request before resolving a working directory or waiting
    // on the repository lock; `relockBaselineLocked` validates again for direct
    // callers.
    relockRequest(args);
    const outerContext = await this.context(options.agent);
    return this.withRepoLock(outerContext.git.root, () => this.relockBaselineLocked(args, options));
  }

  /**
   * Locking body shared with `stageMetrics`, which persists a schema edit and
   * locks it inside one critical section. Callers must already hold the
   * repository lock, so this method never acquires it again.
   *
   * @param {{ expectedBaselineId: string, reason: string, editableTests?: boolean }} args
   * @param {{ agent: unknown, actor?: 'agent' | 'human' | 'system', callId?: string, signal?: AbortSignal, governanceOverride?: Record<string, any> }} options
   */
  async relockBaselineLocked(args, { agent, actor = 'system', callId, signal, governanceOverride } = {}) {
    const { expected, reason } = relockRequest(args);
    const context = await this.context(agent);
    const index = context.journal.index();
    if (!index.project || !index.baseline) fail(ErrorCode.NOT_INITIALIZED, 'Call milestone_init_project first');
    const activeRunIds = this.activeRunIdsFor(context.git.root);
    if (activeRunIds.length > 0) {
      fail(ErrorCode.INVALID_ARGUMENT, 'Wait for active evaluations to finish before relocking the baseline', {
        run_ids: activeRunIds,
      });
    }
    if (index.baseline.baseline_id !== expected) {
      fail(ErrorCode.INVALID_ARGUMENT, 'The active baseline changed; inspect the current project before relocking', {
        expected_baseline_id: expected,
        active_baseline_id: index.baseline.baseline_id,
      });
    }

    // A normal relock adopts on-disk changes. The opt-in migration instead
    // starts from an intact baseline and removes only the old blanket rule.
    const current = await this.readSchema(context.dir);
    const migrate = args.editableTests === true;
    const schema = migrate ? withEditableTests(current) : current;
    if (migrate && (await this.environmentFingerprint(context.git.root, current)).hash !== index.baseline.eval_env_hash) {
      fail(ErrorCode.INVALID_ARGUMENT, 'Resolve existing baseline drift before removing the tests/** lock');
    }
    const env = await this.environmentFingerprint(context.git.root, schema);
    if (env.hash === index.baseline.eval_env_hash) {
      fail(ErrorCode.INVALID_ARGUMENT, 'The schema and protected files already match the active baseline');
    }

    const metricHashes = metricSignatures(schema);
    // A legacy baseline stored no per-metric signatures, so it cannot claim a diff.
    const changedMetrics = index.baseline.metric_hashes
      ? diffMetrics(index.baseline.metric_hashes, metricHashes)
      : [];

    let governance = governanceOverride;
    if (!governance) {
      if (actor === 'agent') {
        const changedSummary = migrate
          ? 'remove tests/** from write protection and the baseline fingerprint'
          : changedMetrics.length
            ? `metrics changed: ${changedMetrics.map((m) => `${m.name} (${m.change})`).join(', ')}`
            : 'protected evaluation files or pipeline fingerprint changed on disk';
        const decision = await this.requireGovernanceApproval({
          kind: 'relock_baseline',
          agent,
          callId,
          signal,
          reason,
          summary: {
            en: `Approve relocking Milestone baseline (${changedSummary})?`,
            zh: migrate
              ? '是否将 tests/** 移出写保护和基线指纹，保留其他保护规则并建立新基线？'
              : `是否批准重新锁定 Milestone 评测基线（${changedSummary}）？`,
          },
          detail: [
            `### Baseline relock request`,
            `- **Active baseline**: \`${index.baseline.baseline_id}\``,
            `- **Change**: ${changedSummary}`,
            `- **Protected files**: ${schema.eval_pipeline.protected_files.map((f) => `\`${f}\``).join(', ') || 'none'}`,
            `- **Reason**: ${reason}`,
          ].join('\n'),
          contextDetails: { baseline_id: index.baseline.baseline_id, changed_metrics: changedMetrics },
        });
        governance = {
          tier: 'review_required',
          actor: 'agent',
          approval: decision?.approval ?? 'user-approved',
        };
      } else {
        governance = { tier: 'review_required', actor, approval: actor === 'human' ? 'user-approved' : 'autonomous' };
      }
    }

    const baselineId = `bl_${randomUUID().slice(0, 8)}`;
    const head = await this.headOrNull(context.git);
    const schemaFile = path.join(context.dir, 'schema.json');
    if (migrate) {
      // Recheck the full old fingerprint (including tests) after approval.
      const onDisk = await this.readSchema(context.dir);
      if ((await this.environmentFingerprint(context.git.root, onDisk)).hash !== index.baseline.eval_env_hash) {
        fail(ErrorCode.INVALID_ARGUMENT, 'Evaluation rules changed during approval; inspect the baseline and retry');
      }
      await writeFileAtomic(this.fs, schemaFile, `${JSON.stringify(schema, null, 2)}\n`);
    }
    await context.journal.append('baseline.locked', {
      baseline_id: baselineId,
      previous_baseline_id: index.baseline.baseline_id,
      schema_hash: schemaHash(schema),
      eval_env_hash: env.hash,
      commit: head,
      protected_files: schema.eval_pipeline.protected_files,
      metric_hashes: metricHashes,
      changed_metrics: changedMetrics,
      governance,
      reason,
    }).catch(async (error) => {
      if (migrate) await writeFileAtomic(this.fs, schemaFile, `${JSON.stringify(current, null, 2)}\n`);
      throw error;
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
      governance,
      governance_tier: governance.tier,
      approval: governance.approval,
      uncommitted_protected_files: uncommitted,
      published,
      ...(publishWarning ? { publish_warning: publishWarning } : {}),
      note: 'Existing records keep their original baseline and trust level; only subsequent evaluations use the new baseline.',
    };
  }

  /**
   * Apply metric or constraint additions/replacements, gated by lifecycle tier:
   * - `bootstrap` (0 eligible VERIFIED runs): autonomous calibration allowed.
   * - `additive` (only new metrics, categories, or stricter constraints): autonomous extension allowed.
   * - `review_required` (modifying/removing existing metrics or constraints after VERIFIED runs exist):
   *   requires explicit human approval when called by an Agent.
   *
   * @param {{ expectedBaselineId: string, reason: string, overrides: Record<string, any> }} args
   * @param {{ agent: unknown, actor?: 'agent' | 'human' | 'system', callId?: string, signal?: AbortSignal }} options
   */
  async stageMetrics(args, { agent, actor = 'system', callId, signal } = { agent: undefined }) {
    const expected = typeof args.expectedBaselineId === 'string' ? args.expectedBaselineId.trim() : '';
    const reason = typeof args.reason === 'string' ? args.reason.trim() : '';
    const overrides = args.overrides && typeof args.overrides === 'object' ? args.overrides : {};
    const hasObject = (kind) => Boolean(overrides[kind] && typeof overrides[kind] === 'object' && !Array.isArray(overrides[kind]));
    const hasArray = (kind) => Array.isArray(overrides[kind]) && overrides[kind].length > 0;
    const hasConstraints = Array.isArray(overrides.constraints);
    if (!expected) fail(ErrorCode.INVALID_ARGUMENT, 'expectedBaselineId is required');
    if (reason.length < 8 || reason.length > 2000) {
      fail(ErrorCode.INVALID_ARGUMENT, 'reason must explain the metric change in 8-2000 characters');
    }
    if (
      !hasObject('raw_metrics') &&
      !hasObject('derived_metrics') &&
      !hasObject('categories') &&
      !hasConstraints &&
      !hasArray('add_constraints') &&
      !hasArray('remove_metrics')
    ) {
      fail(
        ErrorCode.INVALID_ARGUMENT,
        'overrides must specify at least one of raw_metrics, derived_metrics, categories, constraints, add_constraints or remove_metrics',
      );
    }
    const context = await this.context(agent);
    const index = context.journal.index();
    if (!index.project || !index.baseline) fail(ErrorCode.NOT_INITIALIZED, 'Call milestone_init_project first');
    const pendingRunIds = this.activeRunIdsFor(context.git.root);
    if (pendingRunIds.length > 0) {
      fail(ErrorCode.INVALID_ARGUMENT, 'Wait for active evaluations to finish before staging metric changes', {
        run_ids: pendingRunIds,
      });
    }
    if (index.baseline.baseline_id !== expected) {
      fail(ErrorCode.INVALID_ARGUMENT, 'The active baseline changed; inspect the current project before staging metrics', {
        expected_baseline_id: expected,
        active_baseline_id: index.baseline.baseline_id,
      });
    }

    const schema = await this.readSchema(context.dir);
    const nextRaw = { ...schema.raw_metrics };
    const nextDerived = { ...schema.derived_metrics };
    if (hasObject('raw_metrics')) {
      for (const [name, patch] of Object.entries(overrides.raw_metrics)) {
        const prev = schema.raw_metrics?.[name];
        if (prev && patch && typeof patch === 'object' && !Array.isArray(patch)) {
          let extractor = prev.extractor;
          if (patch.extractor && typeof patch.extractor === 'object') {
            extractor = patch.extractor.type && patch.extractor.type !== prev.extractor?.type
              ? {
                ...(prev.extractor?.source_file ? { source_file: prev.extractor.source_file } : {}),
                ...(prev.extractor?.dtype ? { dtype: prev.extractor.dtype } : {}),
                ...patch.extractor,
              }
              : { ...prev.extractor, ...patch.extractor };
          }
          nextRaw[name] = { ...prev, ...patch, extractor };
        } else {
          nextRaw[name] = patch;
        }
        delete nextDerived[name];
      }
    }
    if (hasObject('derived_metrics')) {
      for (const [name, patch] of Object.entries(overrides.derived_metrics)) {
        const prev = schema.derived_metrics?.[name];
        nextDerived[name] = prev && patch && typeof patch === 'object' && !Array.isArray(patch)
          ? { ...prev, ...patch }
          : patch;
        delete nextRaw[name];
      }
    }
    if (hasArray('remove_metrics')) {
      for (const name of overrides.remove_metrics) {
        delete nextRaw[String(name)];
        delete nextDerived[String(name)];
      }
    }
    let nextConstraints = schema.constraints;
    if (hasConstraints) {
      nextConstraints = overrides.constraints.map(normalizeConstraintEntry);
    } else if (hasArray('add_constraints')) {
      const normalized = overrides.add_constraints.map(normalizeConstraintEntry);
      const addedIds = new Set(normalized.map((entry) => entry?.id));
      nextConstraints = [
        ...schema.constraints.filter((entry) => !addedIds.has(entry.id)),
        ...normalized,
      ];
    }

    const next = validateSchema({
      ...schema,
      raw_metrics: nextRaw,
      derived_metrics: nextDerived,
      constraints: nextConstraints,
      ...(hasObject('categories') ? { categories: { ...(schema.categories ?? {}), ...overrides.categories } } : {}),
    });

    const changedMetrics = diffMetrics(metricSignatures(schema), metricSignatures(next));
    const changedConstraints = diffConstraints(schema.constraints, next.constraints);
    if (changedMetrics.length === 0 && changedConstraints.length === 0 && schemaHash(schema) === schemaHash(next)) {
      fail(ErrorCode.INVALID_ARGUMENT, 'The requested metrics and constraints are identical to the current definitions');
    }

    const currentEnv = await this.environmentFingerprint(context.git.root, schema);
    const protectedChanged = currentEnv.hash !== index.baseline.eval_env_hash;
    const classification = classifyStageGovernance({
      index,
      changedMetrics,
      changedConstraints,
      protectedChanged,
    });
    let approval = 'autonomous';
    if (actor === 'agent' && classification.requiresApproval) {
      const summaryItems = [
        ...(protectedChanged ? ['protected evaluation files'] : []),
        ...changedMetrics.filter((m) => m.change !== 'added').map((m) => `metric ${m.name} (${m.change})`),
        ...changedConstraints.filter((c) => c.change !== 'added').map((c) => `constraint ${c.id} (${c.change})`),
      ].join(', ');
      const decision = await this.requireGovernanceApproval({
        kind: 'stage_metrics',
        agent,
        callId,
        signal,
        reason,
        summary: {
          en: `Approve modifying active Milestone rules (${summaryItems})?`,
          zh: `是否批准修改生效中的 Milestone 指标或约束规则（${summaryItems}）？`,
        },
        detail: [
          `### Metric / constraint modification request`,
          `- **Verified runs on record**: ${classification.verifiedEligibleCount}`,
          `- **Metric changes**: ${changedMetrics.map((m) => `\`${m.name}\` (${m.change})`).join(', ') || 'none'}`,
          `- **Constraint changes**: ${changedConstraints.map((c) => `\`${c.id}\` (${c.change})`).join(', ') || 'none'}`,
          `- **Reason**: ${reason}`,
        ].join('\n'),
        contextDetails: {
          tier: classification.tier,
          verified_runs: classification.verifiedEligibleCount,
          changed_metrics: changedMetrics,
          changed_constraints: changedConstraints,
        },
      });
      approval = decision?.approval ?? 'user-approved';
    } else if (actor === 'human') {
      approval = 'user-approved';
    }

    const governance = {
      tier: classification.tier,
      actor,
      approval,
      verified_runs_before: classification.verifiedEligibleCount,
    };

    // Persist and lock inside one critical section: another writer must not slip
    // a schema edit between our write and the baseline that adopts it.
    const locked = await this.withRepoLock(context.git.root, async () => {
      const current = await this.context(agent);
      const currentIndex = current.journal.index();
      if (!currentIndex.project || !currentIndex.baseline) {
        fail(ErrorCode.NOT_INITIALIZED, 'Call milestone_init_project first');
      }
      const activeRunIds = this.activeRunIdsFor(current.git.root);
      if (activeRunIds.length > 0) {
        fail(ErrorCode.INVALID_ARGUMENT, 'Wait for active evaluations to finish before staging metric changes', {
          run_ids: activeRunIds,
        });
      }
      if (currentIndex.baseline.baseline_id !== expected) {
        fail(ErrorCode.INVALID_ARGUMENT, 'The active baseline changed; inspect the current project before staging metrics', {
          expected_baseline_id: expected,
          active_baseline_id: currentIndex.baseline.baseline_id,
        });
      }
      const onDisk = await this.readSchema(current.dir);
      const preparedHash = schemaHash(schema);
      const diskHash = schemaHash(onDisk);
      if (diskHash !== preparedHash) {
        fail(ErrorCode.INVALID_ARGUMENT, 'schema.json changed while this metric change was being prepared; inspect it and retry', {
          prepared_schema_hash: preparedHash,
          disk_schema_hash: diskHash,
        });
      }
      // The tier can only escalate while we waited (more VERIFIED history, or a
      // protected file changed). Fail closed rather than stage unapproved; a
      // `policy-never` session was approved by that policy, not by a person.
      if (actor === 'agent' && approval === 'autonomous') {
        const escalated = classifyStageGovernance({
          index: currentIndex,
          changedMetrics,
          changedConstraints,
          protectedChanged: currentEnv.hash !== currentIndex.baseline.eval_env_hash,
        });
        if (escalated.requiresApproval) {
          fail(
            ErrorCode.APPROVAL_REQUIRED,
            'The governance tier escalated while this change was being prepared; retry so the human can review it',
            { tier: escalated.tier, verified_runs: escalated.verifiedEligibleCount },
          );
        }
      }
      await writeFileAtomic(this.fs, path.join(current.dir, 'schema.json'), `${JSON.stringify(next, null, 2)}\n`);
      return this.relockBaselineLocked(
        { expectedBaselineId: expected, reason },
        { agent, actor, callId, signal, governanceOverride: governance },
      );
    });
    return {
      ...locked,
      changed_metrics: locked.changed_metrics.length > 0 ? locked.changed_metrics : changedMetrics,
      changed_constraints: changedConstraints,
      governance,
      governance_tier: governance.tier,
      approval: governance.approval,
      staged: true,
      note: 'Earlier records keep the definition they were measured under; only later evaluations use the new definition.',
    };
  }

  /**
   * Hosted evaluation: pin a commit synchronously under the repository lock so
   * later workspace edits cannot race the snapshot, then run the isolated
   * pipeline synchronously or in the background.
   *
   * @param {{ hypothesis: string, commitMessage?: string, commitPaths?: string[], background?: boolean, asyncWorktree?: boolean, timeoutSec?: number }} args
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
    const outerContext = await this.context(agent);
    const runId = `run_${Date.now().toString(36)}_${randomUUID().slice(0, 6)}`;
    const shouldWait = args.background !== true && args.asyncWorktree !== true;
    const runSignal = shouldWait ? signal : undefined;
    const startedAt = new Date().toISOString();
    const startedMs = Date.now();

    // Phase A (fast, serialized per repository): pin the commit, sample the
    // baseline fingerprint and append `run.started` BEFORE returning to the caller.
    const prepared = await this.withRepoLock(outerContext.git.root, async () => {
      const context = await this.context(agent);
      const index = context.journal.index();
      if (!index.project) fail(ErrorCode.NOT_INITIALIZED, 'Call milestone_init_project first');
      const schema = await this.readSchema(context.dir);
      this.cacheMatcher(agent, context.git.root, schema);

      const { git } = context;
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
      if (schema.eval_pipeline.use_worktree) {
        await this.requireTrackedPipeline(git, schema);
      }
      const remaining = (await git.status()).filter((entry) => !entry.path.startsWith(`${this.journalDir}/`));
      const branch = await git.currentBranch();
      const preEnv = await this.environmentFingerprint(git.root, schema);
      const runDir = path.join(context.dir, 'runs', runId);
      await this.fs.mkdir(path.join(runDir, 'artifacts'), { recursive: true });

      await context.journal.append('run.started', {
        run_id: runId,
        commit: commit.id,
        hypothesis,
        session_id: sessionId,
        use_worktree: schema.eval_pipeline.use_worktree,
        started_at: startedAt,
      });

      return { context, index, schema, commit, branch, remaining, preEnv, runDir };
    });

    const promise = this.executePreparedRun({
      runId,
      ...prepared,
      hypothesis,
      args,
      sessionId,
      startedAt,
      startedMs,
      signal: runSignal,
    }).catch(async (error) => {
      this.activeRuns.delete(runId);
      const recorded = prepared.context.journal.index().runs.get(runId);
      if (!recorded || recorded.status !== 'failed') {
        await prepared.context.journal.append('run.finished', {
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

    this.activeRuns.set(runId, { promise, startedAt, repoRoot: path.resolve(outerContext.git.root) });

    if (shouldWait) {
      const record = await promise;
      return {
        run_id: runId,
        status: 'succeeded',
        record: summarizeRecord(record, [], undefined, prepared.schema),
        summary: recordSummary(record),
      };
    }
    promise.catch((error) => {
      this.logger.warn(`milestone run ${runId} failed: ${error?.message ?? error}`);
    });
    return {
      run_id: runId,
      commit: shortHash(prepared.commit.id),
      status: 'running',
      background: true,
      poll: `Call milestone_query_and_branch with action="get_run" and run_id="${runId}" to read the outcome.`,
      note: 'The commit is pinned and the evaluation continues without blocking this turn; read the record once the run succeeds.',
    };
  }

  /**
   * Phase B: execute the pipeline inside an isolated clone/worktree and commit
   * the resulting immutable record.
   */
  async executePreparedRun(input) {
    const {
      runId,
      context,
      index,
      schema,
      commit,
      branch,
      remaining,
      preEnv,
      runDir,
      hypothesis,
      args,
      sessionId,
      startedAt,
      startedMs,
      signal,
    } = input;
    const { git } = context;
    const useWorktree = schema.eval_pipeline.use_worktree;
    const useSandboxClone = useWorktree && this.sandboxAvailable;
    const workspace = useWorktree ? path.join(os.tmpdir(), `milestone-${runId}`) : git.root;
    let worktreeCreated = false;
    let cloneCreated = false;
    try {
      if (useWorktree) {
        if (useSandboxClone) {
          await git.addClone(workspace, commit.id);
          cloneCreated = true;
        } else {
          await git.addWorktree(workspace, commit.id);
          worktreeCreated = true;
        }
      }

      await this.cleanBuildOutputs(workspace, schema);
      const execution = await this.runPipeline(workspace, schema, args.timeoutSec, signal);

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

      const telemetry = await this.telemetry?.({ sessionId }).catch(() => null);
      const record = Journal.finalizeRecord({
        record_id: `rec_${randomUUID().slice(0, 12)}`,
        schema_version: schema.schema_version,
        repo_id: context.repoId,
        revision: 1,
        commit: {
          id: commit.id,
          short: shortHash(commit.id),
          parents: commit.parents,
          branch,
          committed_at: commit.committedAt,
          message: commit.subject || null,
        },
        run: {
          run_id: runId,
          trigger: { kind: 'agent', session_id: sessionId ?? null },
          started_at: startedAt,
          finished_at: new Date().toISOString(),
          executor: 'hosted',
          isolation: useSandboxClone ? 'clone' : useWorktree ? 'worktree' : 'in-place',
          sandbox_enforcement: execution.enforcement ?? 'none',
          devices: execution.devices ?? [],
          devices_requested: execution.devicesRequested ?? [],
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
      await this.withRepoLock(git.root, () => this.publishJournal(context, record.commit.id)).catch((error) => {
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
   * @param {{ objectives?: { metric: string, goal?: string }[], includeTainted?: boolean, ignoreConstraints?: boolean, includeOutdated?: boolean }} args
   */
  async queryPareto(args, { agent }) {
    const { schema, index } = await this.projectState(agent);
    if (!schema) fail(ErrorCode.NOT_INITIALIZED, 'Call milestone_init_project first');
    const catalog = metricCatalog(schema);
    const objectives = normalizeObjectives(args.objectives, catalog);
    const records = [...index.records.values()].map(record => summarizeRecord(record, [], undefined, schema));
    const result = rankRecords(records, objectives, {
      ...args,
      epochs: index.baselines,
      activeBaselineId: index.baseline?.baseline_id ?? null,
    });
    const byId = new Map(records.map(record => [record.record_id, record]));
    return {
      project: schema.project_name,
      objectives,
      baseline_id: index.baseline?.baseline_id ?? null,
      ...result,
      frontier: result.frontier.map(id => byId.get(id)),
      note: 'Hard-constraint failures, tainted records and outdated metric definitions stay out of the frontier by default.',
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
      if (!sessionId || hasSessionCounters(record.telemetry)) {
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
    const pareto = rankRecords(history, objectives, {
      epochs: index.baselines,
      activeBaselineId: index.baseline?.baseline_id ?? null,
    });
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
   * Fill missing counters from the log at capture time (or commit time for
   * records without a capture timestamp). Never overwrite an embedded value.
   *
   * @param {any} record
   * @param {readonly { at: number, turns: number, steps: number, tokens: number, elapsed_ms: number | null }[] | null} timeline
   */
  withSessionTelemetry(record, timeline) {
    if (!record) return record;
    const known = record.telemetry;
    if (hasSessionCounters(known) || !timeline?.length) return record;
    const capturedAt = Date.parse(known?.captured_at);
    const at = Number.isFinite(capturedAt) ? capturedAt : Date.parse(record.committed_at);
    if (!Number.isFinite(at)) return record;
    const sample = sampleAt(timeline, at);
    if (!sample) return record;
    const telemetry = { ...known };
    for (const field of SESSION_COUNTERS) {
      if (!Number.isFinite(telemetry[field]) && Number.isFinite(sample[field])) {
        telemetry[field] = sample[field];
        if (field === 'tokens') telemetry.token_source = 'session-log';
      }
    }
    if (!Number.isFinite(telemetry.elapsed_ms) && Number.isFinite(sample.elapsed_ms)) telemetry.elapsed_ms = sample.elapsed_ms;
    return { ...record, telemetry };
  }

  /** @param {{ runId: string }} args */
  async getRun(args, { agent }) {
    const { index, schema } = await this.projectState(agent);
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
      ...(stored ? { record: summarizeRecord(stored, index.annotations.get(stored.record_id) ?? [], undefined, schema) } : {}),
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
    const entry = pipelineEntry(schema.eval_pipeline);
    if (!entry) return;
    const target = path.resolve(git.root, schema.eval_pipeline.cwd, entry);
    const relative = path.relative(git.root, resolveInside(git.root, target));
    const tracked = !path.isAbsolute(entry) && await git.isTracked(relative.replaceAll(path.sep, '/'));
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
      result = await this.exec([pipeline.executable, ...pipeline.args], {
        cwd,
        timeoutMs,
        signal,
        confine: pipeline.confine !== false,
        devices: pipeline.devices ?? [],
      });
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
      devices: result.devices ?? [],
      devicesRequested: result.devicesRequested ?? [],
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
        const hash = sha256Bytes(buffer);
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
    const plannedConstraints = compiledConstraintsOf(schema);
    const results = schema.constraints.map((constraint) => {
      const compiled = plannedConstraints.get(constraint.id) ?? compileExpression(constraint.expr);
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
    const patterns = [...schema.eval_pipeline.protected_files].sort();
    const prefixes = patterns.filter(isProtectedGlob).map((pattern) => {
      const base = resolveInside(root, protectedGlobPrefix(pattern));
      return path.relative(root, base).replaceAll(path.sep, '/') || '.';
    });
    const ignored = prefixes.length > 0 ? await new Git({ exec: this.exec, root }).ignoredPaths(prefixes) : new Set();
    for (const relative of patterns) {
      if (isProtectedGlob(relative)) {
        const files = await this.expandGlob(root, relative);
        for (const file of files) {
          const name = path.relative(root, file).replaceAll(path.sep, '/');
          if (!ignored.has(name)) entries.push({ path: name, hash: await this.hashFile(file) });
        }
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
    return sha256Bytes(buffer);
  }

  /** Very small `dir/**` expansion; deeper globs are refused. */
  async expandGlob(root, pattern) {
    const base = resolveInside(root, protectedGlobPrefix(pattern));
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

function withEditableTests(schema) {
  const pipeline = schema.eval_pipeline;
  const entry = 'scripts/milestone/eval.mjs';
  if (schema.preset !== 'code_stats' || pipeline.executable !== 'node' || pipeline.cwd !== '.' || pipelineEntry(pipeline) !== entry ||
      !pipeline.protected_files.includes(entry) || !pipeline.protected_files.includes('tests/**')) {
    fail(ErrorCode.INVALID_ARGUMENT, 'editable_tests requires the standard code_stats evaluator and a tests/** lock');
  }
  return validateSchema({
    ...schema,
    eval_pipeline: { ...pipeline, protected_files: pipeline.protected_files.filter((file) => file !== 'tests/**') },
  });
}

function pipelineEntry({ args }) {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--') return args[i + 1];
    if (arg === '-') return undefined; // stdin, not a script file
    // Python options with an operand; module/inline invocations have no script path.
    if (arg === '-X' || arg === '-W') i++;
    else if (/^-[cm](?:$|[^-])/.test(arg)) return undefined;
    else if (!arg.startsWith('-')) return arg;
  }
  return undefined;
}

const isProtectedGlob = (pattern) => /[*?[\]]/.test(pattern);
const protectedGlobPrefix = (pattern) => pattern.replace(/\/\*\*?$/, '');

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
 * Re-evaluate every derived metric from stored raw values in dependency
 * topological order. A derived metric is paper arithmetic over measurements, so
 * a formula change applies to history without re-running the pipeline.
 *
 * @param {Record<string, any>} schema
 * @param {Record<string, any>} rawValues
 * @returns {Record<string, number | null>}
 */
export function derivedValues(schema, rawValues) {
  /** @type {Record<string, number | null>} */
  const values = {};
  const derived = schema?.derived_metrics ?? {};
  if (Object.keys(derived).length === 0) return values;
  const plan = schema?.__plan ?? compileAll(derived, []);
  const lookup = (name) => {
    if (Object.hasOwn(rawValues, name)) return rawValues[name];
    if (Object.hasOwn(values, name)) return values[name];
    return undefined;
  };
  for (const name of plan.order) {
    const compiled = plan.compiled.get(name) ?? compileExpression(derived[name].expr);
    const value = evaluateExpression(compiled, lookup);
    values[name] = typeof value === 'number' ? value : null;
  }
  return values;
}

/**
 * Projection values for one record: stored raw measurements, derived metrics
 * recomputed under the current schema (including domain-error `null` overrides),
 * and the names that changed.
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
    const normalized = value === undefined ? null : value;
    merged[name] = normalized;
    const prior = stored[name] ?? null;
    if (prior !== normalized) recomputed.push(name);
  }
  return { values: merged, recomputed };
}

/**
 * Re-evaluate any constraint that depends on a recomputed derived metric so a
 * formula fix updates constraint verdicts coherently across history.
 *
 * @param {Record<string, any>} finalized
 * @param {Record<string, any> | null | undefined} schema
 * @param {Record<string, number | null>} allValuesMap
 * @param {readonly string[]} recomputed
 */
function constraintsFor(finalized, schema, allValuesMap, recomputed) {
  const baseResults = Array.isArray(finalized.constraint_results) ? finalized.constraint_results : [];
  if (!schema || recomputed.length === 0 || !Array.isArray(schema.constraints) || schema.constraints.length === 0) {
    return {
      passed: finalized.constraints_passed,
      failed: baseResults.filter((entry) => entry.passed !== true).map((entry) => entry.id),
    };
  }
  const recomputedSet = new Set(recomputed);
  const byId = new Map(baseResults.map((entry) => [entry.id, entry]));
  const plannedConstraints = compiledConstraintsOf(schema);
  let touched = false;
  for (const constraint of schema.constraints) {
    const compiled = plannedConstraints.get(constraint.id) ?? compileExpression(constraint.expr);
    if (!compiled.deps.some((dep) => recomputedSet.has(dep))) continue;
    touched = true;
    const value = evaluateExpression(compiled, (name) => allValuesMap[name]);
    const passed = value === null ? null : Boolean(value);
    byId.set(constraint.id, {
      id: constraint.id,
      expr: constraint.expr,
      severity: constraint.severity,
      description: constraint.description,
      passed,
    });
  }
  if (!touched) {
    return {
      passed: finalized.constraints_passed,
      failed: baseResults.filter((entry) => entry.passed !== true).map((entry) => entry.id),
    };
  }
  const results = [...byId.values()];
  return {
    passed: results.every((entry) => entry.severity !== 'hard' || entry.passed === true),
    failed: results.filter((entry) => entry.passed !== true).map((entry) => entry.id),
  };
}

/**
 * Compiled constraints keyed by id, taken from the validation plan. Evaluating a
 * record must never write a compile cache back onto the schema object, because
 * `schema_hash` has to stay a function of the file's own content.
 *
 * @param {Record<string, any> | null | undefined} schema
 * @returns {Map<string, ReturnType<typeof compileExpression>>}
 */
function compiledConstraintsOf(schema) {
  const planned = schema?.__plan?.constraintSpecs ?? [];
  return new Map(planned.map((entry) => [entry.id, entry.compiled]));
}

/**
 * Validate and normalize a baseline-lock request. Kept pure so the locking
 * wrapper can report argument errors before it resolves a working directory.
 *
 * @param {{ expectedBaselineId?: unknown, reason?: unknown } | null | undefined} args
 * @returns {{ expected: string, reason: string }}
 */
function relockRequest(args) {
  const expected = typeof args?.expectedBaselineId === 'string' ? args.expectedBaselineId.trim() : '';
  const reason = typeof args?.reason === 'string' ? args.reason.trim() : '';
  if (!expected) fail(ErrorCode.INVALID_ARGUMENT, 'expectedBaselineId is required');
  if (reason.length < 8 || reason.length > 2000) {
    fail(ErrorCode.INVALID_ARGUMENT, 'reason must explain the baseline change in 8-2000 characters');
  }
  return { expected, reason };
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
    .filter((metric) => metric.goal !== 'none');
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
    return {
      metric: metric.name,
      goal,
      label: metric.label,
      unit: metric.unit,
      kind: metric.kind,
      ...(metric.raw_deps ? { raw_deps: metric.raw_deps } : {}),
    };
  });
}

/**
 * Classify a metric/constraint staging request into its governance tier.
 *
 * @param {{
 *   index: ReturnType<Journal['index']>,
 *   changedMetrics: { name: string, change: 'added' | 'modified' | 'removed' }[],
 *   changedConstraints: { id: string, change: 'added' | 'modified' | 'removed' }[],
 *   protectedChanged?: boolean,
 * }} input
 */
export function classifyStageGovernance({ index, changedMetrics, changedConstraints, protectedChanged = false }) {
  let verifiedEligibleCount = 0;
  for (const record of index.records.values()) {
    if (record.provenance?.trust_level === 'VERIFIED' && record.constraints_passed === true) {
      verifiedEligibleCount += 1;
    }
  }
  if (protectedChanged) {
    return { tier: 'review_required', requiresApproval: true, verifiedEligibleCount };
  }
  if (verifiedEligibleCount === 0) {
    return { tier: 'bootstrap', requiresApproval: false, verifiedEligibleCount };
  }
  const destructiveMetric = changedMetrics.some((entry) => entry.change !== 'added');
  const destructiveConstraint = changedConstraints.some((entry) => entry.change !== 'added');
  if (!destructiveMetric && !destructiveConstraint) {
    return { tier: 'additive', requiresApproval: false, verifiedEligibleCount };
  }
  return { tier: 'review_required', requiresApproval: true, verifiedEligibleCount };
}

/**
 * Compare two constraint lists by `id` (ignoring free-text description).
 *
 * @param {readonly Record<string, any>[] | undefined} before
 * @param {readonly Record<string, any>[] | undefined} after
 */
function normalizeConstraintEntry(entry) {
  if (typeof entry === 'string') {
    const expr = entry.trim();
    return { id: `c_${sha256(expr).slice(7, 15)}`, expr, severity: 'hard', description: '' };
  }
  return entry;
}

export function diffConstraints(before = [], after = []) {
  const sig = (c) => sha256(canonicalJson({ id: c.id, expr: c.expr, severity: c.severity ?? 'hard' }));
  const beforeMap = new Map(before.map((c) => [c.id, sig(c)]));
  const afterMap = new Map(after.map((c) => [c.id, sig(c)]));
  const changes = [];
  for (const [id, hash] of afterMap) {
    const prev = beforeMap.get(id);
    if (!prev) changes.push({ id, change: 'added' });
    else if (prev !== hash) changes.push({ id, change: 'modified' });
  }
  for (const id of beforeMap.keys()) {
    if (!afterMap.has(id)) changes.push({ id, change: 'removed' });
  }
  return changes.sort((a, b) => a.id.localeCompare(b.id));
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
  const constraintSummary = constraintsFor(finalized, schema, all, recomputed);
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
    devices: finalized.run.devices ?? [],
    devices_requested: finalized.run.devices_requested ?? [],
    constraints_passed: constraintSummary.passed,
    failed_constraints: constraintSummary.failed,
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
  const requested = record.run.devices_requested ?? [];
  if (requested.length > 0) {
    const granted = record.run.devices ?? [];
    lines.push(`devices: ${granted.length > 0 ? granted.join(', ') : `none resolved (declared ${requested.join(', ')})`}`);
  }
  if (record.provenance.warnings.length > 0) lines.push(`warnings: ${record.provenance.warnings.join('; ')}`);
  return lines.join('\n');
}
