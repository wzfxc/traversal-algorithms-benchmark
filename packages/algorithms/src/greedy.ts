import { TRACE_EVENT } from '@pathfinding/shared';

import { createHeuristic } from './heuristics';
import { finishQuery, startQuery, type PathfindingAlgorithm } from './query';

/**
 * Greedy best-first search.
 *
 * Idea: always expand the discovered vertex that seems closest to the target, by the heuristic
 * h(v) alone; the distance already travelled is ignored.
 * Complexity: O((n + m) log n) in the worst case, usually far fewer vertices than Dijkstra.
 * Guarantees: finds a path if one exists, with no bound on its quality.
 * Source: Russell and Norvig, Artificial Intelligence: A Modern Approach, ch. 3.5.
 */
export const greedy: PathfindingAlgorithm = (graph, source, target, options, workspace) => {
  const query = startQuery(graph, source, target, options, workspace);
  const { recorder, stats, maxExpanded } = query;
  const { prev, prevEdge, seen, heap, generation } = query.workspace;
  const { offsets, targets } = graph;
  const h = createHeuristic(graph, target, options.metric, options.heuristic);

  let expanded = 0;
  let relaxed = 0;
  let pushes = 1;
  let maxFrontier = 1;
  let found = false;

  prev[source] = -1;
  seen[source] = generation;
  heap.push(h(source), source);
  recorder?.record(TRACE_EVENT.frontier, source, -1);

  // Every vertex enters the heap once, so there are no outdated entries.
  while (heap.size > 0) {
    if (expanded >= maxExpanded) {
      stats.limitReached = true;
      break;
    }
    const v = heap.pop();
    expanded++;
    recorder?.record(TRACE_EVENT.expanded, v, prev[v]!);
    if (v === target) {
      found = true;
      break;
    }
    for (let e = offsets[v]!, end = offsets[v + 1]!; e < end; e++) {
      relaxed++;
      const u = targets[e]!;
      if (seen[u] === generation) continue;
      seen[u] = generation;
      prev[u] = v;
      prevEdge[u] = e;
      heap.push(h(u), u);
      pushes++;
      if (heap.size > maxFrontier) maxFrontier = heap.size;
      recorder?.record(TRACE_EVENT.frontier, u, v);
    }
  }

  stats.expanded = expanded;
  stats.relaxed = relaxed;
  stats.pushes = pushes;
  stats.pops = expanded;
  stats.maxFrontier = maxFrontier;
  return finishQuery(graph, source, target, options, query, found);
};
