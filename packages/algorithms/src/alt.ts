import type { Landmarks } from '@pathfinding/shared';

import { bestFirst } from './astar';
import type { Heuristic } from './heuristics';
import type { PathfindingAlgorithm } from './query';

/**
 * The triangle inequality gives, for every landmark L, two lower bounds on the distance from v
 * to t:
 *
 *     d(v, t) >= d(v, L) - d(t, L)      and      d(v, t) >= d(L, t) - d(L, v).
 *
 * The heuristic is the largest of them. Each is consistent, so their maximum is too. Infinite
 * distances need no special case: a bound of +Infinity means that v cannot reach t, and a
 * NaN or -Infinity is never larger than the current value.
 */
export function landmarkHeuristic(landmarks: Landmarks, target: number): Heuristic {
  const { from, to } = landmarks;
  const k = landmarks.ids.length;
  const fromTarget = from.slice(target * k, (target + 1) * k);
  const toTarget = to.slice(target * k, (target + 1) * k);

  return (v) => {
    let bound = 0;
    for (let i = 0, at = v * k; i < k; i++, at++) {
      const behind = to[at]! - toTarget[i]!;
      if (behind > bound) bound = behind;
      const ahead = fromTarget[i]! - from[at]!;
      if (ahead > bound) bound = ahead;
    }
    return bound;
  };
}

/**
 * ALT: A*, Landmarks, Triangle inequality.
 *
 * Idea: precompute the distances between a few landmarks and all vertices; they bound the rest
 * of a path far better than the straight line, above all for the `time` metric, where the
 * straight line must be divided by the largest speed of the graph.
 * Complexity: preprocessing is two Dijkstra runs per landmark, O(k (n + m) log n) time and
 * 2 k n distances of memory; a query is A* with O(k) per estimate. All landmarks are used for
 * every vertex.
 * Guarantees: optimal.
 * Source: A. Goldberg, C. Harrelson, "Computing the shortest path: A* search meets graph
 * theory", SODA, 2005.
 */
export const alt: PathfindingAlgorithm = (graph, source, target, options, workspace) => {
  const { landmarks } = options;
  if (!landmarks) throw new RangeError('ALT needs preprocessed landmarks');
  if (landmarks.metric !== options.metric) {
    throw new RangeError(`The landmarks are for "${landmarks.metric}", not "${options.metric}"`);
  }
  if (landmarks.from.length !== graph.n * landmarks.ids.length) {
    throw new RangeError('The landmarks are not those of this graph');
  }
  const h = landmarkHeuristic(landmarks, target);
  return bestFirst(graph, source, target, options, h, 1, workspace);
};
