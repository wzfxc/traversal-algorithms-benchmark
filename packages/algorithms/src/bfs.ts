import { TRACE_EVENT } from '@pathfinding/shared';

import { finishQuery, startQuery, type PathfindingAlgorithm } from './query';

/**
 * Breadth-first search.
 *
 * Idea: visit vertices in order of the number of edges from the source, using a FIFO queue.
 * Complexity: O(n + m) time, O(n) memory.
 * Guarantees: the path with the fewest edges. Weights are ignored, so it is generally not the
 * shortest or fastest path; it serves as a baseline.
 * Like all algorithms here, it recognizes the target when it expands it, not when it first
 * sees it, so that `expanded` counts are comparable.
 * Source: E. F. Moore, "The shortest path through a maze", 1959; Cormen et al., ch. 20.2.
 */
export const bfs: PathfindingAlgorithm = (graph, source, target, options, workspace) => {
  const query = startQuery(graph, source, target, options, workspace);
  const { recorder, stats, maxExpanded } = query;
  const { prev, prevEdge, seen, list, generation } = query.workspace;
  const { offsets, targets } = graph;

  let head = 0;
  let tail = 0;
  let relaxed = 0;
  let maxFrontier = 1;
  let found = false;

  list[tail++] = source;
  seen[source] = generation;
  prev[source] = -1;
  recorder?.record(TRACE_EVENT.frontier, source, -1);

  while (head < tail) {
    if (head >= maxExpanded) {
      stats.limitReached = true;
      break;
    }
    const v = list[head++]!;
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
      list[tail++] = u;
      if (tail - head > maxFrontier) maxFrontier = tail - head;
      recorder?.record(TRACE_EVENT.frontier, u, v);
    }
  }

  stats.expanded = head;
  stats.relaxed = relaxed;
  stats.pushes = tail;
  stats.pops = head;
  stats.maxFrontier = maxFrontier;
  return finishQuery(graph, source, target, options, query, found);
};
