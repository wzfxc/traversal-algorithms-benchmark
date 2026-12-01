import { getWeights } from '@pathfinding/graph';
import { TRACE_EVENT } from '@pathfinding/shared';

import { finishBidirectional, startBidirectionalQuery, type PathfindingAlgorithm } from './query';

/**
 * Bidirectional Dijkstra.
 *
 * Idea: run Dijkstra from the source and, on the transposed graph, from the target at the same
 * time. Two balls of half the radius cover far fewer vertices than one ball of the full radius.
 * Every relaxed edge whose end the other side has already reached gives a source-target path;
 * the best one is kept.
 * Stopping rule: stop when topF + topB >= best, where topF and topB are the smallest keys of the
 * two queues. Any path still unseen would have to cost at least topF + topB. Stopping as soon as
 * one vertex is expanded by both sides would be wrong.
 * Complexity: O((n + m) log n), in practice about half the expansions of Dijkstra on road
 * networks. The side with the smaller top key is expanded.
 * `expanded` counts the vertices of both sides, so a vertex may count twice.
 * Guarantees: optimal for non-negative weights.
 * Sources: G. Dantzig, Linear Programming and Extensions, 1962; I. Pohl, "Bi-directional
 * search", 1971; A. Goldberg, C. Harrelson, "Computing the shortest path: A* search meets graph
 * theory", SODA, 2005 (the stopping rule).
 */
export const bidijkstra: PathfindingAlgorithm = (graph, source, target, options, workspace) => {
  const query = startBidirectionalQuery(graph, source, target, options, workspace);
  const { recorder, stats, maxExpanded } = query;
  const forward = query.workspace;
  const backward = forward.backward;
  const { offsets, targets } = graph;
  const reverse = graph.reverse!;
  const weights = getWeights(graph, options.metric);

  let expanded = 0;
  let relaxed = 0;
  let pushes = 2;
  let pops = 0;
  let maxFrontier = 2;
  /** Cost of the cheapest path found so far and the vertex where its halves join. */
  let best = source === target ? 0 : Infinity;
  let meet = source === target ? source : -1;

  for (const [side, start] of [
    [forward, source],
    [backward, target],
  ] as const) {
    side.dist[start] = 0;
    side.prev[start] = -1;
    side.seen[start] = side.generation;
    side.heap.push(0, start);
    recorder?.record(TRACE_EVENT.frontier, start, -1);
  }

  for (;;) {
    // Outdated entries must not stand in for the smallest key of a queue.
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
    // An exhausted queue has seen everything it can reach: `best` is final.
    if (forward.heap.size === 0 || backward.heap.size === 0) break;
    if (forward.heap.minKey + backward.heap.minKey >= best) break;
    if (expanded >= maxExpanded) {
      stats.limitReached = true;
      meet = -1; // the path found so far is not proven to be the shortest
      break;
    }

    const isForward = forward.heap.minKey <= backward.heap.minKey;
    const side = isForward ? forward : backward;
    const other = isForward ? backward : forward;
    const { dist, prev, prevEdge, seen, closed, heap, generation } = side;
    const starts = isForward ? offsets : reverse.offsets;
    const ends = isForward ? targets : reverse.sources;

    const v = heap.pop();
    pops++;
    closed[v] = generation;
    expanded++;
    recorder?.record(isForward ? TRACE_EVENT.expanded : TRACE_EVENT.expandedBackward, v, prev[v]!);

    const distance = dist[v]!;
    for (let i = starts[v]!, end = starts[v + 1]!; i < end; i++) {
      relaxed++;
      const u = ends[i]!;
      // The forward edge, which holds the weight, also when walking backwards.
      const e = isForward ? i : reverse.edge[i]!;
      const candidate = distance + weights[e]!;
      if (seen[u] === generation && candidate >= dist[u]!) continue;
      seen[u] = generation;
      dist[u] = candidate;
      prev[u] = v;
      prevEdge[u] = e;
      heap.push(candidate, u);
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
