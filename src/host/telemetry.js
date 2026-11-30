/**
 * Session telemetry used by two consumers: the evaluation records (a snapshot
 * taken when a run finishes) and the panel's session-log backfill (so records
 * written before telemetry existed still plot against turns/tokens/time).
 *
 * Everything here takes plain data — a `createdAt` and a list of session events
 * shaped `{ type, time, data }` — so the maths is testable without a live Host.
 */

/**
 * Fold one session's events into turns and token totals.
 *
 * @param {readonly { type: string, data?: any }[]} events
 * @returns {{ turns: number, tokens: number }}
 */
export function foldEvents(events) {
  let turns = 0;
  let tokens = 0;
  for (const event of events || []) {
    if (!event) continue;
    if (event.type === 'turn/start') {
      turns += 1;
      continue;
    }
    if (event.type !== 'assistant/message') continue;
    const usage = event.data?.usage;
    if (!usage) continue;
    const total = usage.totalTokens ?? (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0);
    if (Number.isFinite(total)) tokens += total;
  }
  return { turns, tokens };
}

/**
 * Current totals for one session.
 *
 * @param {{ createdAt: number, events: readonly any[], now?: number }} input
 */
export function summarizeSession({ createdAt, events, now = Date.now() }) {
  const { turns, tokens } = foldEvents(events);
  const elapsedMs = Number.isFinite(createdAt) ? Math.max(0, now - createdAt) : null;
  return {
    turns,
    tokens,
    elapsed_ms: elapsedMs,
    token_source: 'session',
    captured_at: new Date(now).toISOString(),
  };
}

/**
 * Cumulative samples, one per event that changes the counters, so a past
 * timestamp can be answered without replaying the whole log each time.
 *
 * @param {{ createdAt: number, events: readonly any[] }} input
 */
export function sessionSamples({ createdAt, events }) {
  const samples = [];
  let turns = 0;
  let tokens = 0;
  for (const event of events || []) {
    if (!event) continue;
    let changed = false;
    if (event.type === 'turn/start') {
      turns += 1;
      changed = true;
    } else if (event.type === 'assistant/message') {
      const usage = event.data?.usage;
      if (usage) {
        const total = usage.totalTokens ?? (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0);
        if (Number.isFinite(total)) {
          tokens += total;
          changed = true;
        }
      }
    }
    if (!changed) continue;
    samples.push({
      at: Number(event.time) || 0,
      turns,
      tokens,
      elapsed_ms: Number.isFinite(createdAt) ? Math.max(0, (Number(event.time) || 0) - createdAt) : null,
    });
  }
  return samples;
}

/**
 * The last sample at or before `timestamp`, which is what the session knew when
 * that revision was committed.
 *
 * @param {readonly { at: number }[]} samples
 * @param {number} timestamp
 */
export function sampleAt(samples, timestamp) {
  let found;
  for (const sample of samples || []) {
    if (sample.at > timestamp) break;
    found = sample;
  }
  return found;
}
