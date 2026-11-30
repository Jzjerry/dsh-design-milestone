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
