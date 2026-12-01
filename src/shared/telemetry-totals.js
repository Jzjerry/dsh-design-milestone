const fields = ['turns', 'steps', 'tokens', 'elapsed_ms'];

/**
 * Records must already be in the selected scope's commit order. Each sample is
 * a Session lifetime counter, not the cost of this evaluation. Count only new
 * work, even when a Session resumes after several other Sessions' commits.
 * Older unattributed samples share one anonymous baseline; missing counters
 * stay missing rather than implying that no work took place.
 */
export function withTelemetryTotals(records) {
  const highWater = new Map();
  const sum = Object.fromEntries(fields.map(field => [field, 0]));
  return records.map(record => {
    const id = record.session_id || null;
    const previous = highWater.get(id) || {};
    const cumulative_telemetry = {};
    for (const field of fields) {
      const value = record.telemetry?.[field];
      if (!Number.isFinite(value) || value < 0) continue;
      const prior = previous[field] ?? 0;
      if (value > prior) {
        sum[field] += value - prior;
        previous[field] = value;
      }
      cumulative_telemetry[field] = sum[field];
    }
    highWater.set(id, previous);
    return { ...record, cumulative_telemetry };
  });
}
