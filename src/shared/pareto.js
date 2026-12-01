/**
 * Pareto (non-dominated) selection over already-validated metric vectors.
 *
 * Pure and dependency-free so that the Host, the tests and any future Client
 * preview agree on exactly one implementation.
 */

/**
 * @typedef {{ metric: string, goal: 'minimize' | 'maximize' }} Objective
 * @typedef {{ id: string, values: Record<string, number | null> }} Candidate
 */

/**
 * Sign that turns "better" into "smaller" for each objective.
 * @param {Objective['goal']} goal
 */
function direction(goal) {
  return goal === 'maximize' ? -1 : 1;
}

/**
 * Compute the non-dominated set.
 *
 * Candidates missing any objective value are excluded before comparison; the
 * caller decides whether such records may participate at all.
 *
 * @param {readonly Candidate[]} candidates
 * @param {readonly Objective[]} objectives
 */
export function paretoFrontier(candidates, objectives) {
  if (objectives.length === 0) {
    throw new Error('paretoFrontier requires at least one objective');
  }
  const vectors = [];
  const excluded = [];
  for (const candidate of candidates) {
    const vector = [];
    let complete = true;
    for (const objective of objectives) {
      const raw = candidate.values[objective.metric];
      if (typeof raw !== 'number' || !Number.isFinite(raw)) {
        complete = false;
        break;
      }
      vector.push(raw * direction(objective.goal));
    }
    if (!complete) {
      excluded.push({ id: candidate.id, reason: 'MISSING_OBJECTIVE' });
      continue;
    }
    vectors.push({ id: candidate.id, vector });
  }

  /** @type {string[]} */
  const frontier = [];
  /** @type {string[]} */
  const dominated = [];
  for (let i = 0; i < vectors.length; i += 1) {
    let isDominated = false;
    for (let j = 0; j < vectors.length; j += 1) {
      if (i === j) continue;
      if (dominates(vectors[j].vector, vectors[i].vector)) {
        isDominated = true;
        break;
      }
    }
    if (isDominated) dominated.push(vectors[i].id);
    else frontier.push(vectors[i].id);
  }

  const order = new Map(vectors.map((entry, index) => [entry.id, index]));
  frontier.sort((a, b) => {
    const va = vectors[order.get(a)].vector;
    const vb = vectors[order.get(b)].vector;
    for (let k = 0; k < va.length; k += 1) {
      if (va[k] !== vb[k]) return va[k] - vb[k];
    }
    return a < b ? -1 : a > b ? 1 : 0;
  });

  return { frontier, dominated, excluded };
}

/**
 * Canonical epoch key of one metric under a given baseline.
 *
 * Raw metrics are keyed by their own extractor signature; derived metrics are
 * recomputed from stored raw values, so they stay comparable across baselines
 * unless one of their transitive raw dependencies changed its extractor.
 *
 * @param {string | null | undefined} baselineId
 * @param {readonly { baseline_id: string, metric_hashes?: Record<string, string> | null }[] | undefined} epochs
 * @param {string} metric
 * @param {{ derived?: boolean, rawDeps?: readonly string[] }} [options]
 */
export function metricDefinitionKey(baselineId, epochs, metric, options = {}) {
  if (options.derived) {
    const deps = options.rawDeps ?? [];
    if (deps.length === 0) return 'derived';
    if (!epochs || epochs.length === 0) return `b:${baselineId ?? 'none'}`;
    const epoch = epochs.find((entry) => entry.baseline_id === baselineId);
    if (!epoch?.metric_hashes) return `b:${baselineId ?? 'none'}`;
    return `d:${deps.map((dep) => `${dep}=${epoch.metric_hashes[dep] ?? `b:${baselineId ?? 'none'}`}`).join('&')}`;
  }
  if (!epochs || epochs.length === 0) return `b:${baselineId ?? 'none'}`;
  const epoch = epochs.find((entry) => entry.baseline_id === baselineId);
  const signature = epoch?.metric_hashes?.[metric];
  return signature ? `s:${signature}` : `b:${baselineId ?? 'none'}`;
}

/** Rank summarized records; apply the same trust, constraint and epoch policy in all scope projections. */
export function rankRecords(
  records,
  objectives,
  { includeTainted = false, ignoreConstraints = false, includeOutdated = false, epochs, activeBaselineId } = {},
) {
  const candidates = [], excluded = [];
  const checkEpochs = includeOutdated !== true && Array.isArray(epochs) && epochs.length > 0 && Boolean(activeBaselineId);
  const activeKeys = checkEpochs
    ? objectives.map((obj) =>
        metricDefinitionKey(activeBaselineId, epochs, obj.metric, {
          derived: obj.kind === 'derived',
          rawDeps: obj.raw_deps,
        }),
      )
    : null;

  for (const { record_id, baseline_id, trust_level, constraints_passed, values } of records) {
    if (includeTainted !== true && trust_level !== 'VERIFIED' && trust_level !== 'ARTIFACT') {
      excluded.push({ record_id, reason: `TRUST_${trust_level ?? 'UNKNOWN'}` });
    } else if (ignoreConstraints !== true && constraints_passed !== true) {
      excluded.push({ record_id, reason: 'HARD_CONSTRAINT_FAILED' });
    } else if (
      activeKeys &&
      objectives.some(
        (obj, idx) =>
          metricDefinitionKey(baseline_id, epochs, obj.metric, {
            derived: obj.kind === 'derived',
            rawDeps: obj.raw_deps,
          }) !== activeKeys[idx],
      )
    ) {
      excluded.push({ record_id, reason: 'OUTDATED_DEFINITION' });
    } else {
      candidates.push({ id: record_id, values });
    }
  }
  const result = paretoFrontier(candidates, objectives);
  return { frontier: result.frontier, dominated_count: result.dominated.length, considered: candidates.length,
    excluded: excluded.concat(result.excluded.map(({ id, reason }) => ({ record_id: id, reason }))) };
}

/**
 * True when `a` is at least as good as `b` everywhere and strictly better
 * somewhere. Vectors are already normalized so that smaller is better.
 *
 * @param {readonly number[]} a
 * @param {readonly number[]} b
 */
export function dominates(a, b) {
  let strictlyBetter = false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] > b[i]) return false;
    if (a[i] < b[i]) strictlyBetter = true;
  }
  return strictlyBetter;
}
