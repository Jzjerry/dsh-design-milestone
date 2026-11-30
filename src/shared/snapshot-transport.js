import { rankRecords } from './pareto.js';
import { withTelemetryTotals } from './telemetry-totals.js';

/** Public repository configuration is safe to keep on screen while the scope changes. */
export function emptyScope(data, scope) {
  const { ok, initialized, repo, project, preset, baseline_id, head, metrics, objectives, protected_files } = data;
  return { ok, initialized, repo, project, preset, baseline_id, head, metrics, objectives, protected_files,
    scope, records: [], sessions: [], frontier: [], excluded: [], active_runs: [] };
}

export function snapshotFailure(previous, key, sessionId, scope, error) {
  if (!error.transient || previous?.sessionId !== sessionId || !previous.data?.initialized) return { key, error };
  if (previous.key === key && !previous.failure) return { ...previous, stale: true };
  return { key, sessionId, data: emptyScope(previous.data, scope), failure: error };
}

export async function fetchSnapshot(sessionId, scope, signal, request = fetch) {
  const query = new URLSearchParams({ sessionId, scope });
  const fail = (key, params, transient = false) => Object.assign(new Error(key), { i18nKey: key, i18nParams: params, transient });
  let response;
  try {
    response = await request(`api/milestone/snapshot?${query}`, {
      headers: { accept: 'application/json' }, credentials: 'same-origin', signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw fail('error.server', undefined, true);
  }
  const { status } = response;
  const retryable = status >= 500 || status === 408 || status === 429;
  if (status === 401 || status === 403) throw fail('error.ownerOnly');
  if (!response.headers.get('content-type')?.includes('application/json')) throw fail('error.http', { status }, retryable);
  let data;
  try { data = await response.json(); } catch { throw fail('error.http', { status }, retryable); }
  if (!response.ok) {
    if (['NOT_GIT_REPO', 'SESSION_UNAVAILABLE'].includes(data?.error?.code)) return data;
    if (retryable || !data?.error) throw fail('error.request', { status }, retryable);
  }
  if (!data?.initialized) return data;
  const rows = data.records || [];
  if (scope === 'repo') {
    // At the legacy window limit the Client cannot recover earlier sessions' counters.
    return rows.length >= 60 && rows.some(row => !row.cumulative_telemetry) ? { ...data, partial_scope: true } : data;
  }
  if (data.scope === 'session' && rows.every(row => row.session_id === sessionId)) return data;

  // Legacy Host ignores scope and returns the repository's last 60 records. Never label
  // that as a complete session history or retain repository-wide annotations/aggregates.
  const records = withTelemetryTotals(rows.filter(row => row.session_id === sessionId)
    .map(({ cumulative_telemetry, ...row }) => row));
  const { frontier, excluded } = data.objectives?.length ? rankRecords(records, data.objectives) : { frontier: [], excluded: [] };
  return { ...emptyScope(data, scope), partial_scope: true, records, frontier, excluded,
    sessions: records.length ? [{ id: sessionId, short: sessionId.slice(-8), records: records.length,
      telemetry: records.some(row => Number.isFinite(row.telemetry?.turns)) }] : [],
    active_runs: (data.active_runs || []).filter(run => run.session_id === sessionId) };
}
