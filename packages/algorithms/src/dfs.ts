import { TRACE_EVENT } from '@pathfinding/shared';

import { finishQuery, startQuery, type PathfindingAlgorithm } from './query';

/**
 * Depth-first search, iterative: recursion would overflow the call stack on large graphs.
 *
 * Idea: follow one branch as far as possible, then step back to the last vertex that still has
 * an untried edge. An explicit stack holds the current branch and `cursor[v]` the next edge.
 * Complexity: O(n + m) time, O(n) memory.
 * Guarantees: finds a path if one exists, with no bound on its quality.
 * Source: Cormen et al., Introduction to Algorithms, ch. 20.3.
 */
export const dfs: PathfindingAlgorithm = (graph, source, target, options, workspace) => {
  const query = startQuery(graph, source, target, options, workspace);
  const { recorder, stats, maxExpanded } = query;
  const { prev, prevEdge, seen, list: stack, cursor, generation } = query.workspace;
  const { offsets, targets } = graph;

  let depth = 0;
  let expanded = 0;
  let relaxed = 0;
  let pushes = 0;
  let maxFrontier = 0;
  let found = false;

  // Push a newly discovered vertex; it is expanded at once.
  let next = source;
  prev[source] = -1;
  while (next >= 0) {
    if (expanded >= maxExpanded) {
      stats.limitReached = true;
      break;
    }
    seen[next] = generation;
    cursor[next] = offsets[next]!;
    stack[depth++] = next;
    pushes++;
    expanded++;
    if (depth > maxFrontier) maxFrontier = depth;
    recorder?.record(TRACE_EVENT.frontier, next, prev[next]!);
    recorder?.record(TRACE_EVENT.expanded, next, prev[next]!);
    if (next === target) {
      found = true;
      break;
    }

    // Find the next undiscovered vertex, stepping back while the top has none.
    next = -1;
    while (depth > 0 && next < 0) {
      const v = stack[depth - 1]!;
      const e = cursor[v]!;
      if (e === offsets[v + 1]!) {
        depth--;
        continue;
      }
      cursor[v] = e + 1;
      relaxed++;
      const u = targets[e]!;
      if (seen[u] !== generation) {
        prev[u] = v;
        prevEdge[u] = e;
        next = u;
      }
    }
  }

  stats.expanded = expanded;
  stats.relaxed = relaxed;
  stats.pushes = pushes;
  stats.pops = pushes - depth;
  stats.maxFrontier = maxFrontier;
  return finishQuery(graph, source, target, options, query, found);
};
