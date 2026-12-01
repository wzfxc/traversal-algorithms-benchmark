import { getWeights } from '@pathfinding/graph';
import { TRACE_EVENT } from '@pathfinding/shared';

import { createHeuristic } from './heuristics';
import { finishBidirectional, startBidirectionalQuery, type PathfindingAlgorithm } from './query';

/**
 * Bidirectional A* with average potentials.
 *
 * Idea: search from both ends, each side steered towards the other end. Two independent
 * heuristics would give the two sides different reduced edge weights, and the stopping rule of
 * bidirectional Dijkstra would no longer hold. Instead both use one potential
 *
 *     p(v) = (h_target(v) - h_source(v)) / 2,
 *
 * the forward side ordering vertices by g(v) + p(v) and the backward side by g(v) - p(v). If
 * both heuristics are consistent, p is consistent for both directions.
 * Stopping rule: topF + topB >= best, as without potentials, because p cancels out in the sum.
 * Complexity: O((n + m) log n); the average potential steers less sharply than h_target alone.
 * Guarantees: optimal with consistent heuristics; closed vertices are never reopened.
 * Sources: T. Ikeda et al., "A fast algorithm for finding better routes by AI search
 * techniques", VNIS, 1994; Goldberg and Harrelson, SODA, 2005.
 */
export const biastar: PathfindingAlgorithm = (graph, source, target, options, workspace) => {
  const query = startBidirectionalQuery(graph, source, target, options, workspace);
  const { recorder, stats, maxExpanded } = query;
  const forward = query.workspace;
  const backward = forward.backward;
  const { offsets, targets } = graph;
  const reverse = graph.reverse!;
  const weights = getWeights(graph, options.metric);
  const toTarget = createHeuristic(graph, target, options.metric, options.heuristic);
  // The estimates are symmetric, so the distance to the source also bounds the way from it.
  const toSource = createHeuristic(graph, source, options.metric, options.heuristic);
  const potential = (v: number) => (toTarget(v) - toSource(v)) / 2;

  let expanded = 0;
  let relaxed = 0;
  let pushes = 2;
  let pops = 0;
  let maxFrontier = 2;
  let best = source === target ? 0 : Infinity;
  let meet = source === target ? source : -1;

  for (const [side, start, sign] of [
    [forward, source, 1],
    [backward, target, -1],
  ] as const) {
    side.dist[start] = 0;
    side.prev[start] = -1;
    side.seen[start] = side.generation;
    side.heap.push(sign * potential(start), start);
    recorder?.record(TRACE_EVENT.frontier, start, -1);
  }

  for (;;) {
    while (forward.heap.size > 0 && forward.closed[forward.heap.minItem] === forward.generation) {
      forward.heap.pop();
      pops++;
    }
    while (
      backward.heap.size > 0 &&
      backward.closed[backward.heap.minItem] === backward.generation
    ) {
      backward.heap.pop();
      pops++;
    }
    if (forward.heap.size === 0 || backward.heap.size === 0) break;
    if (forward.heap.minKey + backward.heap.minKey >= best) break;
    if (expanded >= maxExpanded) {
      stats.limitReached = true;
      meet = -1; // not proven to be the shortest
      break;
    }

    const isForward = forward.heap.minKey <= backward.heap.minKey;
    const side = isForward ? forward : backward;
    const other = isForward ? backward : forward;
    const { dist, prev, prevEdge, seen, closed, heap, generation } = side;
    const starts = isForward ? offsets : reverse.offsets;
    const ends = isForward ? targets : reverse.sources;
    const sign = isForward ? 1 : -1;

    const v = heap.pop();
    pops++;
    closed[v] = generation;
    expanded++;
    recorder?.record(isForward ? TRACE_EVENT.expanded : TRACE_EVENT.expandedBackward, v, prev[v]!);

    const distance = dist[v]!;
    for (let i = starts[v]!, end = starts[v + 1]!; i < end; i++) {
      relaxed++;
      const u = ends[i]!;
      if (closed[u] === generation) continue; // expanded vertices are final
      const e = isForward ? i : reverse.edge[i]!;
      const candidate = distance + weights[e]!;
      if (seen[u] === generation && candidate >= dist[u]!) continue;
      seen[u] = generation;
      dist[u] = candidate;
      prev[u] = v;
      prevEdge[u] = e;
      heap.push(candidate + sign * potential(u), u);
      pushes++;
      const size = forward.heap.size + backward.heap.size;
      if (size > maxFrontier) maxFrontier = size;
      recorder?.record(TRACE_EVENT.frontier, u, v);
      if (other.seen[u] === other.generation && candidate + other.dist[u]! < best) {
        best = candidate + other.dist[u]!;
        meet = u;
      }
    }
  }

  if (meet >= 0) recorder?.record(TRACE_EVENT.meeting, meet, forward.prev[meet]!);
  stats.expanded = expanded;
  stats.relaxed = relaxed;
  stats.pushes = pushes;
  stats.pops = pops;
  stats.maxFrontier = maxFrontier;
  return finishBidirectional(graph, source, target, options, query, meet);
};
