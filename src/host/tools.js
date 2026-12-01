/**
 * Agent tools.
 *
 * These are thin adapters: argument validation, one service call, and a bounded
 * text projection. No tool accepts a metric value, which is the property that
 * keeps hallucinated numbers out of the record store.
 */
import { describeFailure } from '../shared/errors.js';

const OUTPUT_SCHEMA = { type: 'object', additionalProperties: true };

/**
 * @param {string} text
 * @returns {{ type: 'text', text: string }[]}
 */
function textBlocks(text) {
  return [{ type: 'text', text }];
}

/**
 * @param {import('./service.js').MilestoneService} service
 * @param {{ version: string }} meta
 */
export function createToolDefinitions(service, meta) {
  return [
    {
      name: 'milestone_init_project',
      description:
        'Initialise Milestone in the current Git repository: writes the evaluation schema for a preset, excludes the local store from Git, and locks the baseline environment hash. Refuses to run twice.',
      parameters: {
        type: 'object',
        properties: {
          preset: {
            type: 'string',
            description: 'Preset id: code_stats, gpu_kernel or ic_vivado.',
          },
          project_name: { type: 'string', description: 'Display name for the project. Defaults to the preset title.' },
          install_templates: {
            type: 'boolean',
            description: 'Copy the preset starter scripts into the repository (default true).',
          },
          overrides: {
            type: 'object',
            description:
              'Optional partial overrides for raw_metrics, derived_metrics, categories, constraints or eval_pipeline. ' +
              'Register or extend metrics here; give a metric a "category" to select a declared category or create a new one, ' +
              'and declare its label/order under "categories" (for example {"categories":{"profiling":{"label":"Profiling","order":50}}, ' +
              '"raw_metrics":{"cache_miss":{"category":"profiling","label":"Cache miss rate","unit":"ratio","goal":"minimize",' +
              '"extractor":{"source_file":"bench/report.json","type":"jsonpath","path":"$.miss","dtype":"float"}}}}).',
            additionalProperties: true,
          },
        },
        required: ['preset'],
      },
      output: { schema: OUTPUT_SCHEMA, render: (_args, value) => textBlocks(renderInit(value)) },
      async execute(args, exec) {
        return service.initProject(
          {
            preset: stringArg(args.preset, 'preset'),
            projectName: optionalString(args.project_name),
            installTemplates: args.install_templates !== false,
            overrides: isObject(args.overrides) ? args.overrides : {},
          },
          { agent: exec.agent },
        );
      },
    },
    {
      name: 'milestone_relock_baseline',
      description:
        'After a human has reviewed and edited the current schema or protected evaluation files, lock that on-disk state as a new baseline and publish the journal. This does not edit rules or rewrite old records; previous TAINTED records stay unchanged and only later evaluations use the new baseline.',
      parameters: {
        type: 'object',
        properties: {
          expected_baseline_id: {
            type: 'string',
            description: 'The currently active baseline id. The operation refuses to proceed if another baseline was locked meanwhile.',
          },
          reason: {
            type: 'string',
            description: 'Human-reviewed reason for changing the evaluation baseline, such as correcting a report extractor pattern.',
          },
        },
        required: ['expected_baseline_id', 'reason'],
      },
      output: { schema: OUTPUT_SCHEMA, render: (_args, value) => textBlocks(renderRelock(value)) },
      async execute(args, exec) {
        return service.relockBaseline(
          {
            expectedBaselineId: stringArg(args.expected_baseline_id, 'expected_baseline_id'),
            reason: stringArg(args.reason, 'reason'),
          },
          { agent: exec.agent },
        );
      },
    },
    {
      name: 'milestone_stage_metrics',
      description:
        'Add or replace metric definitions after the project is initialised. The change is staged as a new baseline: earlier records keep the definition they were measured under, so their values stay comparable only within their own segment. Use it when a report format changes or a new measurement is needed.',
      parameters: {
        type: 'object',
        properties: {
          expected_baseline_id: {
            type: 'string',
            description: 'The currently active baseline id. The call refuses to proceed if another baseline was locked meanwhile.',
          },
          overrides: {
            type: 'object',
            description:
              'Metric definitions to add or replace: raw_metrics, derived_metrics and categories. An existing metric is replaced whole, so a modification must repeat its label, unit, goal and extractor.',
            additionalProperties: true,
          },
          reason: {
            type: 'string',
            description: 'Why the metric definition changed, such as a corrected report column or a new measurement.',
          },
        },
        required: ['expected_baseline_id', 'overrides', 'reason'],
      },
      output: { schema: OUTPUT_SCHEMA, render: (_args, value) => textBlocks(renderStage(value)) },
      async execute(args, exec) {
        return service.stageMetrics(
          {
            expectedBaselineId: stringArg(args.expected_baseline_id, 'expected_baseline_id'),
            overrides: isObject(args.overrides) ? args.overrides : {},
            reason: stringArg(args.reason, 'reason'),
          },
          { agent: exec.agent },
        );
      },
    },
    {
      name: 'milestone_run_eval',
      description:
        'Pin the working tree to a commit, run the hosted evaluation in an isolated snapshot, extract metrics deterministically and store one record. Takes no metric values: numbers come only from the artefacts.',
      parameters: {
        type: 'object',
        properties: {
          hypothesis: {
            type: 'string',
            description: 'The design hypothesis for this modification. Required; no metric values allowed.',
          },
          commit_message: { type: 'string', description: 'Commit message used when commit_paths are given.' },
          commit_paths: {
            type: 'array',
            items: { type: 'string' },
            description: 'Exact paths to commit before evaluating. Any other dirty path makes the run tainted.',
          },
          async_worktree: {
            type: 'boolean',
            description: 'Legacy alias of wait=false; prefer wait.',
          },
          wait: {
            type: 'boolean',
            description:
              'Block until the run finishes and return its record. Default false: the run continues in the background and this call returns a run_id immediately, so a long pipeline never stalls the turn. Poll with milestone_query_and_branch action="get_run".',
          },
          timeout_sec: { type: 'number', description: 'Override the pipeline timeout for this run.' },
        },
        required: ['hypothesis'],
      },
      output: { schema: OUTPUT_SCHEMA, render: (_args, value) => textBlocks(value.summary ?? renderRun(value)) },
      async execute(args, exec) {
        try {
          return await service.runEval(
            {
              hypothesis: stringArg(args.hypothesis, 'hypothesis'),
              commitMessage: optionalString(args.commit_message),
              commitPaths: Array.isArray(args.commit_paths) ? args.commit_paths.map(String) : undefined,
              background: args.wait !== true && args.async_worktree !== false,
              timeoutSec: typeof args.timeout_sec === 'number' ? args.timeout_sec : undefined,
            },
            { agent: exec.agent, signal: exec.signal },
          );
        } catch (error) {
          throw new Error(`[${describeFailure(error).code}] ${describeFailure(error).message}`);
        }
      },
    },
    {
      name: 'milestone_annotate',
      description:
        'Attach a post-hoc attribution note to an existing record. Only adds the observation; recorded values, hypothesis and trust level stay immutable.',
      parameters: {
        type: 'object',
        properties: {
          record_id: { type: 'string', description: 'Record id returned by milestone_run_eval.' },
          commit_hash: { type: 'string', description: 'Full or short commit hash, when the record id is unknown.' },
          observation: { type: 'string', description: 'Attribution for the measured change, based on the real values.' },
        },
        required: ['observation'],
      },
      output: { schema: OUTPUT_SCHEMA, render: (_args, value) => textBlocks(`annotation stored for ${value.record_id}`) },
      async execute(args, exec) {
        return service.annotate({
          agent: exec.agent,
          recordId: optionalString(args.record_id),
          commitHash: optionalString(args.commit_hash),
          observation: stringArg(args.observation, 'observation'),
        });
      },
    },
    {
      name: 'milestone_query_and_branch',
      description:
        'Query stored history or the Pareto frontier, inspect a background run, or fork a branch from a historical milestone. Returns bounded summaries that reference record ids.',
      parameters: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: ['query_history', 'query_pareto', 'get_run', 'checkout_branch'],
            description: 'Which read or navigation operation to perform.',
          },
          metrics: {
            type: 'array',
            items: { type: 'string' },
            description: 'Restrict history values to these metric names.',
          },
          objectives: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                metric: { type: 'string' },
                goal: { type: 'string', enum: ['minimize', 'maximize'] },
              },
              required: ['metric'],
            },
            description: 'Pareto axes. Defaults to the first two goals of the schema.',
          },
          limit: { type: 'number', description: 'History page size, 1-100 (default 20).' },
          include_tainted: { type: 'boolean', description: 'Include tainted records (default false).' },
          ignore_constraints: { type: 'boolean', description: 'Let hard-constraint failures enter the frontier (default false).' },
          run_id: { type: 'string', description: 'Run id for action=get_run.' },
          record_id: { type: 'string', description: 'Record id for action=checkout_branch.' },
          commit_hash: { type: 'string', description: 'Commit hash for action=checkout_branch.' },
          new_branch_name: { type: 'string', description: 'Branch to create for action=checkout_branch.' },
          directory: { type: 'string', description: 'Optional checkout directory for the new branch.' },
        },
        required: ['action'],
      },
      output: { schema: OUTPUT_SCHEMA, render: (_args, value) => textBlocks(renderQuery(value)) },
      async execute(args, exec) {
        const action = stringArg(args.action, 'action');
        if (action === 'query_history') {
          return service.queryHistory(
            { limit: args.limit, includeTainted: args.include_tainted === true, metrics: args.metrics },
            { agent: exec.agent },
          );
        }
        if (action === 'query_pareto') {
          return service.queryPareto(
            {
              objectives: Array.isArray(args.objectives) ? args.objectives : undefined,
              includeTainted: args.include_tainted === true,
              ignoreConstraints: args.ignore_constraints === true,
            },
            { agent: exec.agent },
          );
        }
        if (action === 'get_run') {
          return service.getRun({ runId: stringArg(args.run_id, 'run_id') }, { agent: exec.agent });
        }
        if (action === 'checkout_branch') {
          return service.branchFrom(
            {
              recordId: optionalString(args.record_id),
              commitHash: optionalString(args.commit_hash),
              branchName: stringArg(args.new_branch_name, 'new_branch_name'),
              directory: optionalString(args.directory),
            },
            { agent: exec.agent },
          );
        }
        throw new Error(`Unknown action '${action}'`);
      },
    },
  ];
}

/** Prompt guidance injected only while a project is initialised. */
export const SYSTEM_PROMPT = `## Milestone loop

This repository tracks version metrics with Milestone.

1. Never edit protected baseline files (constraints, testbenches, benchmark and evaluation scripts); the tool guard rejects those writes.
2. After changing source code, call milestone_run_eval with a hypothesis. It returns a run_id immediately and keeps working in the background; poll action="get_run" until the run succeeds or fails. Do not report metric numbers you did not receive from that tool.
3. After reading the returned values, call milestone_annotate with the attribution; the hypothesis is recorded before the numbers exist.
4. After three consecutive runs without an improvement or with failed hard constraints, call milestone_query_and_branch with action="query_pareto" and branch from the best node instead of continuing locally.
5. Preserve trust levels and warnings verbatim: a TAINTED record or an in-place run is weaker evidence than a VERIFIED worktree run.
6. Use milestone_relock_baseline only after an explicit human request to adopt reviewed evaluation-rule changes. It never legitimizes an existing TAINTED record.
7. Use milestone_stage_metrics when a measurement itself must be added or redefined. Staged records are not comparable with earlier ones; report the definition boundary instead of drawing a trend across it.`;

function renderInit(value) {
  const metrics = (value.metrics ?? [])
    .map((metric) => `${metric.name} (${metric.goal}, ${metric.unit}${metric.category ? `, ${metric.category}` : ''})`)
    .join(', ');
  return [
    `Milestone initialised for ${value.project_name} using preset ${value.preset}.`,
    `baseline ${value.baseline_id} at ${value.commit ? value.commit.slice(0, 7) : 'no commit yet'}`,
    `metrics: ${metrics}`,
    value.protected_files?.length ? `protected: ${value.protected_files.join(', ')}` : 'no protected files',
    value.template_warning ?? '',
  ]
    .filter(Boolean)
    .join('\n');
}

function renderRelock(value) {
  return [
    `Baseline relocked: ${value.previous_baseline_id} -> ${value.baseline_id}.`,
    `schema ${value.schema_hash}; environment ${value.eval_env_hash}`,
    value.uncommitted_protected_files?.length
      ? `Commit these protected changes before the next isolated evaluation: ${value.uncommitted_protected_files.join(', ')}`
      : 'No uncommitted protected-file changes.',
    value.published ? 'Updated Git notes with the full journal.' : 'Git notes were not updated.',
    value.publish_warning,
    value.note,
  ].filter(Boolean).join('\n');
}

function renderStage(value) {
  const changed = (value.changed_metrics ?? [])
    .map((entry) => `${entry.name} (${entry.change})`)
    .join(', ');
  return [
    `Metrics staged under baseline ${value.baseline_id} (was ${value.previous_baseline_id}).`,
    changed ? `definitions: ${changed}` : 'no definition change was recorded',
    value.uncommitted_protected_files?.length
      ? `Commit these protected changes before the next isolated evaluation: ${value.uncommitted_protected_files.join(', ')}`
      : 'No uncommitted protected-file changes.',
    value.note,
  ].filter(Boolean).join('\n');
}

function renderRun(value) {
  if (value.status === 'running' || value.background === true) {
    return [
      `run ${value.run_id}: started in the background; this turn is not blocked.`,
      value.poll,
      value.note,
    ].filter(Boolean).join('\n');
  }
  return value.summary ?? `run ${value.run_id}: ${value.status}`;
}

function renderQuery(value) {
  if (value?.frontier) {
    const axes = (value.objectives ?? []).map((objective) => `${objective.metric}(${objective.goal})`).join(' vs ');
    const rows = value.frontier.map(
      (record) => `- ${record.record_id} ${record.commit} ${JSON.stringify(record.values)}`,
    );
    return [
      `Pareto frontier over ${axes}; considered ${value.considered}, frontier ${value.frontier.length}.`,
      ...rows,
      value.note ?? '',
    ]
      .filter(Boolean)
      .join('\n');
  }
  if (value?.records) {
    const rows = value.records.map(
      (record) => `- ${record.record_id} ${record.commit} ${record.trust_level} ${JSON.stringify(record.values)}`,
    );
    return [`history: ${value.returned}/${value.total} records returned.`, ...rows].join('\n');
  }
  return JSON.stringify(value, null, 2).slice(0, 4000);
}

function stringArg(value, field) {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${field} is required`);
  return value.trim();
}

function optionalString(value) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}
