import { getWeights, type Graph } from '@pathfinding/graph';
import { TRACE_EVENT, type SearchOptions, type SearchResult } from '@pathfinding/shared';

import { createHeuristic, type Heuristic } from './heuristics';
import { finishQuery, startQuery, type PathfindingAlgorithm } from './query';
import type { SearchWorkspace } from './workspace';

/**
 * A* search.
 *
 * Idea: expand vertices in order of f(v) = g(v) + h(v), the distance travelled plus an estimate
 * of the rest. The better the estimate, the fewer vertices away from the target are expanded.
 * Complexity: O((n + m) log n) in the worst case (h = 0 gives Dijkstra's algorithm).
 * Guarantees: optimal if h is consistent, h(v) <= w(v, u) + h(u), which also makes it
 * admissible. Every admissible heuristic in `heuristics.ts` is consistent, so an expanded
 * vertex is final and is never expanded again.
 * Source: Hart, Nilsson, Raphael, "A formal basis for the heuristic determination of minimum
 * cost paths", 1968.
 */
export const astar: PathfindingAlgorithm = (graph, source, target, options, workspace) => {
  const h = createHeuristic(graph, target, options.metric, options.heuristic);
  return bestFirst(graph, source, target, options, h, 1, workspace);
};

/**
 * The loop shared by A*, weighted A* and ALT, which orders vertices by g(v) + weight * h(v).
 * They differ only in h and the weight.
 */
export function bestFirst(
  graph: Graph,
  source: number,
  target: number,
  options: SearchOptions,
  h: Heuristic,
  weight: number,
  workspace?: SearchWorkspace,
): SearchResult {
  const query = startQuery(graph, source, target, options, workspace);
  const { recorder, stats, maxExpanded } = query;
  const { dist, prev, prevEdge, seen, closed, heap, generation } = query.workspace;
  const { offsets, targets } = graph;
  const weights = getWeights(graph, options.metric);

  let expanded = 0;
  let relaxed = 0;
  let pushes = 1;
  let pops = 0;
  let maxFrontier = 1;
  let found = false;

  dist[source] = 0;
  prev[source] = -1;
  seen[source] = generation;
  heap.push(weight * h(source), source);
  recorder?.record(TRACE_EVENT.frontier, source, -1);

  while (heap.size > 0) {
    const v = heap.pop();
    pops++;
    if (closed[v] === generation) continue; // an outdated entry
    if (expanded >= maxExpanded) {
      stats.limitReached = true;
      break;
    }
    closed[v] = generation;
    expanded++;
    recorder?.record(TRACE_EVENT.expanded, v, prev[v]!);
    if (v === target) {
      found = true;
      break;
    }
    const distance = dist[v]!;
    for (let e = offsets[v]!, end = offsets[v + 1]!; e < end; e++) {
      relaxed++;
      const u = targets[e]!;
      if (closed[u] === generation) continue; // expanded vertices are final
      const candidate = distance + weights[e]!;
      if (seen[u] === generation && candidate >= dist[u]!) continue;
      seen[u] = generation;
      dist[u] = candidate;
      prev[u] = v;
      prevEdge[u] = e;
      heap.push(candidate + weight * h(u), u);
      pushes++;
      if (heap.size > maxFrontier) maxFrontier = heap.size;
      recorder?.record(TRACE_EVENT.frontier, u, v);
    }
  }

  stats.expanded = expanded;
  stats.relaxed = relaxed;
  stats.pushes = pushes;
  stats.pops = pops;
  stats.maxFrontier = maxFrontier;
  return finishQuery(graph, source, target, options, query, found);
}
