import { bestFirst } from './astar';
import { createHeuristic } from './heuristics';
import type { PathfindingAlgorithm } from './query';

export const DEFAULT_WEIGHT = 1.5;

/**
 * Weighted A*.
 *
 * Idea: order vertices by g(v) + w * h(v) with w > 1. Trusting the estimate more pulls the
 * search towards the target and trades path quality for speed; w = 1 is plain A*.
 * Complexity: as A*, usually with far fewer expanded vertices as w grows.
 * Guarantees: with a consistent h the path costs at most w times the optimum, although every
 * vertex is expanded at most once. Re-expanding improved vertices would keep the same bound at a
 * much higher cost (on road graphs about twice the expansions for w = 1.5).
 * Sources: I. Pohl, "Heuristic search viewed as path finding in a graph", 1970; M. Likhachev,
 * G. Gordon, S. Thrun, "ARA*: Anytime A* with provable bounds on sub-optimality", NIPS, 2003:
 * the bound for an inflated consistent heuristic with each vertex expanded at most once.
 * Measurements with and without re-expansion: docs/measurements/algorithms.md.
 */
export const wastar: PathfindingAlgorithm = (graph, source, target, options, workspace) => {
  const weight = options.weight ?? DEFAULT_WEIGHT;
  if (!(weight >= 1 && Number.isFinite(weight))) {
    throw new RangeError('The weight of weighted A* must be at least 1');
  }
  const h = createHeuristic(graph, target, options.metric, options.heuristic);
  return bestFirst(graph, source, target, options, h, weight, workspace);
};
