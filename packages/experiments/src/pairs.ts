/** The queries of an experiment: the same for all algorithms, reproducible from the seed. */
import { BinaryHeap } from '@pathfinding/algorithms';
import { getWeights, type Graph } from '@pathfinding/graph';
import type { Metric } from '@pathfinding/shared';

export interface Pair {
  /** Position in the sequence of the graph: identifies the pair when a run is continued. */
  seq: number;
  source: number;
  target: number;
  /** Set by rank sampling; otherwise known after the reference search. */
  rank?: number;
}

/** Smallest Dijkstra rank sampled, 2^6: below it queries are too short to time. */
export const MIN_RANK_EXPONENT = 6;

/** Independent pairs of different vertices. A longer sequence starts with the shorter one. */
export function randomPairs(n: number, count: number, random: () => number): Pair[] {
  if (n < 2) throw new RangeError('A graph needs two vertices to have pairs');
  return Array.from({ length: count }, (_, seq) => {
    const source = Math.floor(random() * n);
    const target = (source + 1 + Math.floor(random() * (n - 1))) % n;
    return { seq, source, target };
  });
}

/**
 * Every pair of distinct vertices of a list, in the order of the list: for far routes between
 * the towns of a graph. Towns that share a vertex give no pair.
 */
export function anchorPairs(vertices: readonly number[]): Pair[] {
  const pairs: Pair[] = [];
  for (let i = 0; i < vertices.length; i++) {
    for (let j = i + 1; j < vertices.length; j++) {
      const [source, target] = [vertices[i]!, vertices[j]!];
      if (source !== target) pairs.push({ seq: pairs.length, source, target });
    }
  }
  return pairs;
}

/** The ranks 2^k that exist in a graph of `n` vertices. */
export function ranksOf(n: number): number[] {
  const ranks = [];
  for (let rank = 2 ** MIN_RANK_EXPONENT; rank <= n; rank *= 2) ranks.push(rank);
  return ranks;
}

/**
 * The vertices in the order in which Dijkstra's algorithm expands them from `source`: the
 * vertex at index `r - 1` has Dijkstra rank `r`. The loop breaks ties exactly as `dijkstra`
 * does, so that a search for that vertex expands `r` vertices.
 */
export function settleOrder(graph: Graph, source: number, metric: Metric): Int32Array {
  const { offsets, targets, n } = graph;
  const weights = getWeights(graph, metric);
  const dist = new Float64Array(n).fill(Infinity);
  const closed = new Uint8Array(n);
  const order = new Int32Array(n);
  const heap = new BinaryHeap();
  let count = 0;

  dist[source] = 0;
  heap.push(0, source);
  while (heap.size > 0) {
    const v = heap.pop();
    if (closed[v]) continue;
    closed[v] = 1;
    order[count++] = v;
    for (let e = offsets[v]!; e < offsets[v + 1]!; e++) {
      const u = targets[e]!;
      const candidate = dist[v]! + weights[e]!;
      if (candidate >= dist[u]!) continue;
      dist[u] = candidate;
      heap.push(candidate, u);
    }
  }
  return order.slice(0, count);
}

/** For each random source, one pair per rank 2^k; `seq` runs source by source. */
export function rankPairs(
  graph: Graph,
  sources: number,
  metric: Metric,
  random: () => number,
): Pair[] {
  const ranks = ranksOf(graph.n);
  const pairs: Pair[] = [];
  for (let i = 0; i < sources; i++) {
    const source = Math.floor(random() * graph.n);
    const order = settleOrder(graph, source, metric);
    ranks.forEach((rank, k) => {
      // A vertex that reaches only part of the graph has no vertex of the higher ranks.
      if (rank <= order.length) {
        pairs.push({ seq: i * ranks.length + k, source, target: order[rank - 1]!, rank });
      }
    });
  }
  return pairs;
}
