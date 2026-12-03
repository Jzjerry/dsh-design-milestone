/**
 * Host half of the Milestone bundle.
 *
 * Registers the five Agent tools, the baseline write guard and the loop
 * guidance. All behaviour lives in {@link MilestoneService} so that the panel,
 * the tests and the tools exercise one implementation.
 */
import fs from 'node:fs/promises';
import { registerPanelRoute } from './panel.js';
import { createToolDefinitions, SYSTEM_PROMPT } from './tools.js';
import { sessionSamples, summarizeSession } from './telemetry.js';
import { MilestoneService } from './service.js';
import { injectDeviceBinds, resolveDevices } from './devices.js';

export const name = 'milestone';

/** Hard dependencies: without them the plugin stays inactive instead of throwing. */
export const inject = ['tools', 'subprocess'];

const DEFAULTS = {
  milestoneDir: '.dsh/milestone',
  maxOutputBytes: 262_144,
  maxArtifactBytes: 2 * 1024 * 1024,
  protectFiles: true,
  autoInit: true,
  autoInitPreset: 'code_stats',
};

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {Record<string, any>} config
 */
export function apply(ctx, config = {}) {
  const settings = { ...DEFAULTS, ...config };
  const subprocess = ctx.subprocess;
  const sandbox = ctx.get('sandbox');
  const workingDirectory = ctx.get('workingDirectory');
  const systemPrompt = ctx.get('systemPrompt');
  const sessions = ctx.get('sessions');
  const sessionQuery = ctx.get('sessionQuery');

  /** Plain event list for one Session, or null when it is not in memory. */
  const eventsOf = (sessionId) => {
    const session = sessions?.get?.(sessionId);
    if (!session) return null;
    return { createdAt: session.header?.createdAt, events: session.ownEvents() };
  };

  const exec = makeExec({ subprocess, sandbox, fs });

  const service = new MilestoneService({
    fs,
    exec,
    config: settings,
    logger: {
      info: (message) => ctx.logger?.info?.(`[milestone] ${message}`),
      warn: (message) => ctx.logger?.warn?.(`[milestone] ${message}`),
    },
    telemetry: async ({ sessionId }) => {
      const plain = eventsOf(sessionId);
      return plain ? summarizeSession(plain) : null;
    },
    sessionTimeline: (sessionId) => {
      const plain = eventsOf(sessionId);
      return plain ? sessionSamples(plain) : null;
    },
    // Another Session of the same repository may only exist on disk; read its
    // log through the query service instead of reviving it as a live Agent.
    sessionEvents: async (sessionId) => {
      const live = eventsOf(sessionId);
      if (live) return live;
      if (!sessionQuery?.readSession) return null;
      const snapshot = await sessionQuery.readSession(sessionId);
      if (!snapshot) return null;
      // Match live ownEvents(): inherited work belongs to the parent Session.
      return { createdAt: snapshot.session?.createdAt, events: snapshot.events.slice(snapshot.inheritedEventCount) };
    },
    resolveWorkingDirectory: async (agent) => {
      if (workingDirectory?.ensure) return workingDirectory.ensure(agent);
      const session = ctx.get('sessions')?.get?.(agent?.id);
      const cwd = session?.header?.cwd;
      if (typeof cwd === 'string' && cwd !== '') return cwd;
      throw new Error('No working directory service is available for this Session');
    },
    confirmGovernance: ({ kind, agent, callId, signal, reason, summary, detail }) =>
      requestGovernanceApproval(ctx, { kind, agent, callId, signal, reason, summary, detail }),
  });

  ctx.effect(() => {
    const disposers = createToolDefinitions(service, { version: '0.1.1' }).map((definition) =>
      ctx.tools.register(definition),
    );
    return () => {
      for (const dispose of disposers) dispose();
    };
  });

  if (settings.protectFiles !== false) {
    ctx.effect(() =>
      ctx.tools.guard((execution) =>
        service.protectionDenial(execution.agent, execution.name, execution.arguments)?.reason,
      ),
    );
  }

  if (systemPrompt) {
    ctx.effect(() =>
      systemPrompt.section({
        name: 'milestone-loop',
        order: 950,
        text: (context) => (service.shouldInjectPrompt(context?.scope ?? context?.agent) ? SYSTEM_PROMPT : ''),
      }),
    );
  }

  if (settings.panel !== false) {
    ctx.inject(['connection', 'agents'], (scope) => {
      scope.effect(() => registerPanelRoute({ ctx: scope, service }));
    });
  }

  // Warm the protection matcher as soon as an Agent exists, so a write attempt
  // before the first tool call is already covered. When the repository is a Git
  // checkout with no Milestone schema yet, the default preset is installed so a
  // new workspace starts with usable metrics instead of an empty panel.
  // Deliberately not awaited: agent creation must never wait on a Git round-trip.
  ctx.on('agent/created', ({ agent }) => {
    void (async () => {
      const state = await service.projectState(agent).catch(() => null);
      if (!state) return;
      if (state.index.project) return;
      if (settings.autoInit === false) return;
      const preset = typeof settings.autoInitPreset === 'string' && settings.autoInitPreset.trim()
        ? settings.autoInitPreset.trim()
        : 'code_stats';
      try {
        const initialised = await service.initProject({ preset }, { agent });
        ctx.logger?.info?.(`[milestone] initialised '${preset}' automatically (baseline ${initialised.baseline_id})`);
      } catch (error) {
        if (error?.code !== 'ALREADY_INITIALIZED') {
          ctx.logger?.warn?.(`[milestone] automatic initialisation failed: ${error?.message ?? error}`);
        }
      }
    })().catch(() => {
      // A Session outside a Git repository simply has no Milestone state.
    });
    return undefined;
  });

  ctx.on('agent/disposed', ({ agent }) => {
    service.forgetAgent(agent);
    return undefined;
  });

  return service;
}

/**
 * Route governance approval through DSH's interactive `ctx.userQuestions` seam
 * (with an approval-intent card showing the rule diff), falling back to
 * `ctx.approval` when available and failing closed otherwise.
 */
async function requestGovernanceApproval(ctx, { kind, agent, callId, signal, reason, summary, detail }) {
  if (!agent) return { approved: false, reason: 'Governance approval requires an active Session agent.' };

  const approval = ctx.get('approval');
  // A Session whose approval policy is `never` must not be prompted at all: the
  // decision can only be a refusal, so asking would just be a question the human
  // has already opted out of.
  const policy = typeof approval?.effectivePolicy === 'function' && agent.session
    ? approval.effectivePolicy(agent.session)
    : null;
  if (policy === 'never') {
    return {
      approved: false,
      reason: 'Approval prompts are disabled in this Session (approval policy: never); no baseline rule was changed.',
    };
  }

  const userQuestions = ctx.get('userQuestions');
  let questionError;
  if (userQuestions?.ask) {
    try {
      // An `approval` intent must be a plain blocking ask: `ask()` rejects
      // `wait` on it with BAD_INTENT, so passing `wait: { callId }` here would
      // drop the decision before any Client can show it.
      const answer = await userQuestions.ask({
        agent,
        ...(signal ? { signal } : {}),
        questions: [
          {
            id: 'milestone-governance',
            header: 'Milestone',
            question: summary.en,
            detail,
            options: [
              { label: 'Approve', description: 'Apply this rule change as a new auditable baseline.' },
              { label: 'Reject', description: 'Keep the active baseline and metric definitions unchanged.' },
            ],
            intent: {
              kind: 'approval',
              approve: 'Approve',
              reject: 'Reject',
              subject: { name: 'Milestone' },
              display: {
                question: summary,
                detail: { en: detail, zh: detail },
                approve: { en: 'Approve', zh: '批准' },
              },
            },
          },
        ],
      });
      const item = answer?.answers?.find((entry) => entry.id === 'milestone-governance');
      const approved = item?.selected?.length === 1 && item.selected[0] === 'Approve';
      return approved
        ? { approved: true }
        : { approved: false, reason: 'The user declined the baseline / metric rule change.' };
    } catch (error) {
      if (signal?.aborted || error?.code === 'ASK_ABORTED' || error?.code === 'ASK_CANCELLED') {
        return { approved: false, reason: 'Governance approval was cancelled.' };
      }
      // Fall through to ctx.approval when userQuestions has no attached interactive surface.
      questionError = error;
    }
  }

  if (approval?.request) {
    try {
      const outcome = await approval.request({
        agent,
        toolName: `milestone_${kind}`,
        ...(callId ? { callId } : {}),
        reason: `${summary.en} — ${reason}`,
        displayReason: summary,
        ...(signal ? { signal } : {}),
      });
      if (outcome === 'allowed-once') return { approved: true };
      if (outcome === 'rejected') return { approved: false, reason: 'The user rejected the baseline / metric rule change.' };
      if (outcome === 'cancelled') return { approved: false, reason: 'Governance approval was cancelled.' };
      return { approved: false, reason: 'No interactive approval channel is available in this session.' };
    } catch {
      return { approved: false, reason: 'Governance approval could not be completed outside an active turn.' };
    }
  }

  // No channel accepted the request: say so, instead of reporting a refusal the
  // human never had a chance to give.
  return {
    approved: false,
    reason: questionError
      ? `The approval prompt could not be shown (${questionError.message}). No baseline rule was changed.`
      : 'No interactive approval channel is available in this session; no baseline rule was changed.',
  };
}

/**
 * Adapt the DSH subprocess service to the plain `exec` shape the engine and the
 * Git adapter expect, optionally confining the evaluation through the sandbox.
 *
 * Accelerator pipelines keep the official confinement and get an explicit,
 * allowlisted `--dev-bind` for each device node they declared. DSH's bwrap
 * profile mounts a fresh devtmpfs with `--dev /dev`, which hides /dev/nvidia*
 * and friends; passing the whole host /dev (or disabling confinement) would be
 * far broader than "give this benchmark one GPU".
 *
 * @param {{ subprocess: any, sandbox: any, fs: any }} services
 * @returns {import('./git.js').ExecFn}
 */
export function makeExec({ subprocess, sandbox, fs }) {
  const exec = async (argv, { cwd, timeoutMs, signal, confine, devices } = {}) => {
    let finalArgv = [...argv];
    let enforcement = 'none';
    const requested = devices ?? [];
    let granted = [];
    if (confine && sandbox) {
      const policy = { mode: 'workspace-write', workspaceRoot: cwd, additionalWritableRoots: [] };
      const confined = await sandbox.confine(finalArgv, policy, signal);
      finalArgv = confined.argv;
      enforcement = confined.enforcement ?? 'partial';
    }
    if (requested.length > 0) {
      if (!sandbox || !confine) {
        throw new Error('Device passthrough requires OS confinement; leave eval_pipeline.confine enabled');
      }
      granted = await resolveDevices(fs, requested);
      if (granted.length === 0) {
        // Fail loudly instead of letting the pipeline report a misleading
        // "CUDA is not available" from inside an otherwise healthy sandbox.
        throw new Error(`No accelerator device nodes found for [${requested.join(', ')}] under /dev`);
      }
      // The profile's `--dev /dev` comes before the separator; binding
      // individual nodes there keeps the rest of the device namespace closed.
      finalArgv = injectDeviceBinds(finalArgv, granted);
    }
    const executable = await subprocess.resolveExecutable(finalArgv[0], undefined, signal);
    const handle = subprocess.spawn({
      argv: [executable, ...finalArgv.slice(1)],
      cwd,
      stdio: {
        stdin: 'ignore',
        stdout: { maxBytes: 512 * 1024 },
        stderr: { maxBytes: 256 * 1024 },
      },
      graceMs: 2000,
      signal,
    });
    let timedOut = false;
    const timer = timeoutMs
      ? setTimeout(() => {
          timedOut = true;
          try {
            handle.terminate();
          } catch {
            /* already gone */
          }
        }, timeoutMs)
      : undefined;
    timer?.unref?.();
    let outcome;
    try {
      outcome = await handle.done;
    } finally {
      if (timer) clearTimeout(timer);
    }
    const stdout = handle.collected?.stdout?.readFrom(0).text ?? '';
    const stderr = handle.collected?.stderr?.readFrom(0).text ?? '';
    return {
      code: timedOut ? null : outcome.exitCode,
      stdout,
      stderr: timedOut ? `${stderr}\n[terminated after ${timeoutMs} ms]` : stderr,
      timedOut,
      enforcement,
      devices: granted,
      devicesRequested: requested,
    };
  };
  exec.sandboxAvailable = Boolean(sandbox);
  return exec;
}
