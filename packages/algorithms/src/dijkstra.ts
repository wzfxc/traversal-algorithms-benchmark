import { getWeights } from '@pathfinding/graph';
import { TRACE_EVENT } from '@pathfinding/shared';

import { finishQuery, startQuery, type PathfindingAlgorithm } from './query';

/**
 * Dijkstra's algorithm.
 *
 * Idea: expand vertices in order of their distance from the source; when a vertex is taken
 * from the priority queue its distance is final.
 * Complexity: O((n + m) log n) with a binary heap and lazy deletion.
 * Guarantees: optimal for non-negative weights. It is the reference for all other algorithms.
 * Source: E. W. Dijkstra, "A note on two problems in connexion with graphs", 1959.
 */
export const dijkstra: PathfindingAlgorithm = (graph, source, target, options, workspace) => {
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
  heap.push(0, source);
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
      const candidate = distance + weights[e]!;
      if (seen[u] === generation && candidate >= dist[u]!) continue;
      seen[u] = generation;
      dist[u] = candidate;
      prev[u] = v;
      prevEdge[u] = e;
      heap.push(candidate, u);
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
};
