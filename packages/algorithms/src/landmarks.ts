/** The preprocessing of ALT: choose landmarks and compute the distances from and to them. */
import { getWeights, type Graph } from '@pathfinding/graph';
import {
  mulberry32,
  type LandmarkStrategy,
  type Landmarks,
  type Metric,
} from '@pathfinding/shared';

import { BinaryHeap } from './heap';

/** `avoid` costs twice the preprocessing and expands 5-20% fewer vertices than `farthest`. */
export const DEFAULT_LANDMARK_STRATEGY: LandmarkStrategy = 'avoid';
export const DEFAULT_LANDMARK_SEED = 42;

export interface LandmarkOptions {
  metric: Metric;
  count: number;
  strategy?: LandmarkStrategy;
  seed?: number;
}

interface Tree {
  dist: Float64Array;
  /** Vertices in the order in which they were settled. */
  order: Int32Array;
  /** Previous vertex of the shortest path tree, -1 for the root. */
  parent: Int32Array;
}

/** Dijkstra from `root` to every vertex; `backward` gives the distances to `root` instead. */
function shortestPathTree(graph: Graph, root: number, metric: Metric, backward: boolean): Tree {
  const reverse = graph.reverse!;
  const offsets = backward ? reverse.offsets : graph.offsets;
  const ends = backward ? reverse.sources : graph.targets;
  const weights = getWeights(graph, metric);
  const dist = new Float64Array(graph.n).fill(Infinity);
  const parent = new Int32Array(graph.n).fill(-1);
  const closed = new Uint8Array(graph.n);
  const order = new Int32Array(graph.n);
  const heap = new BinaryHeap();
  let settled = 0;

  dist[root] = 0;
  heap.push(0, root);
  while (heap.size > 0) {
    const v = heap.pop();
    if (closed[v]) continue;
    closed[v] = 1;
    order[settled++] = v;
    for (let i = offsets[v]!, end = offsets[v + 1]!; i < end; i++) {
      const u = ends[i]!;
      const candidate = dist[v]! + weights[backward ? reverse.edge[i]! : i]!;
      if (candidate >= dist[u]!) continue;
      dist[u] = candidate;
      parent[u] = v;
      heap.push(candidate, u);
    }
  }
  return { dist, order: order.subarray(0, settled), parent };
}

/** The vertex with the largest finite value that is not a landmark yet. */
function farthestOf(values: Float64Array, chosen: ReadonlySet<number>): number {
  let best = -1;
  let largest = -1;
  for (let v = 0; v < values.length; v++) {
    const value = values[v]!;
    if (value > largest && value < Infinity && !chosen.has(v)) {
      largest = value;
      best = v;
    }
  }
  if (best >= 0) return best;
  // Nothing reachable is left: any other vertex will do.
  let v = 0;
  while (chosen.has(v)) v++;
  return v;
}

/**
 * `avoid` (Goldberg and Werneck, 2005): in the shortest path tree of a random root, find the
 * region that the present landmarks cover worst and put the next landmark at a leaf behind it.
 * Returns `undefined` if the tree has no badly covered region.
 */
function avoidCandidate(
  graph: Graph,
  metric: Metric,
  root: number,
  chosen: readonly number[],
  from: readonly Float64Array[],
  to: readonly Float64Array[],
): number | undefined {
  const { dist, order, parent } = shortestPathTree(graph, root, metric, false);
  const size = new Float64Array(graph.n);
  const covered = new Uint8Array(graph.n);
  const heaviestChild = new Int32Array(graph.n).fill(-1);
  for (const landmark of chosen) covered[landmark] = 1;

  // The weight of a vertex: how much its distance from the root exceeds the present bound.
  for (const v of order) {
    let bound = 0;
    for (let i = 0; i < chosen.length; i++) {
      const behind = to[i]![root]! - to[i]![v]!;
      if (behind > bound && behind < Infinity) bound = behind;
      const ahead = from[i]![v]! - from[i]![root]!;
      if (ahead > bound && ahead < Infinity) bound = ahead;
    }
    size[v] = Math.max(0, dist[v]! - bound);
  }
  // Children are settled after their parents, so backwards every subtree is complete in time.
  let heaviest = -1;
  for (let i = order.length - 1; i >= 0; i--) {
    const v = order[i]!;
    if (covered[v]) size[v] = 0; // a subtree with a landmark is covered well enough
    if (heaviest < 0 || size[v]! > size[heaviest]!) heaviest = v;
    const above = parent[v]!;
    if (above < 0) continue;
    if (covered[v]) covered[above] = 1;
    else {
      size[above]! += size[v]!;
      const sibling = heaviestChild[above]!;
      if (sibling < 0 || size[v]! > size[sibling]!) heaviestChild[above] = v;
    }
  }
  if (heaviest < 0 || size[heaviest]! <= 0) return undefined;
  let leaf = heaviest;
  while (heaviestChild[leaf]! >= 0) leaf = heaviestChild[leaf]!;
  return chosen.includes(leaf) ? undefined : leaf;
}

/**
 * Choose `count` landmarks and compute their distance arrays. The result depends only on the
 * graph and the options.
 */
export function preprocessLandmarks(graph: Graph, options: LandmarkOptions): Landmarks {
  const { metric, strategy = DEFAULT_LANDMARK_STRATEGY, seed = DEFAULT_LANDMARK_SEED } = options;
  if (!graph.reverse) throw new RangeError('Landmarks need the transposed graph');
  if (!(Number.isInteger(options.count) && options.count >= 1)) {
    throw new RangeError('The number of landmarks must be a positive integer');
  }
  const count = Math.min(options.count, graph.n);
  const random = mulberry32(seed);
  const vertex = () => Math.floor(random() * graph.n);

  const ids: number[] = [];
  const chosen = new Set<number>();
  const from: Float64Array[] = [];
  const to: Float64Array[] = [];
  /** `farthest`: the distance from the nearest landmark so far. */
  const nearest = new Float64Array(graph.n).fill(Infinity);

  const add = (landmark: number) => {
    ids.push(landmark);
    chosen.add(landmark);
    const forward = shortestPathTree(graph, landmark, metric, false).dist;
    from.push(forward);
    to.push(shortestPathTree(graph, landmark, metric, true).dist);
    for (let v = 0; v < graph.n; v++) if (forward[v]! < nearest[v]!) nearest[v] = forward[v]!;
  };

  // The first one is the vertex farthest from a random one.
  add(farthestOf(shortestPathTree(graph, vertex(), metric, false).dist, chosen));
  while (ids.length < count) {
    const candidate =
      strategy === 'avoid' ? avoidCandidate(graph, metric, vertex(), ids, from, to) : undefined;
    add(candidate ?? farthestOf(nearest, chosen));
  }

  // Interleaved by vertex: an estimate reads the distances of one vertex together.
  const k = ids.length;
  const interleave = (columns: Float64Array[]) => {
    const out = new Float64Array(graph.n * k);
    columns.forEach((column, i) => {
      for (let v = 0; v < graph.n; v++) out[v * k + i] = column[v]!;
    });
    return out;
  };
  return { metric, ids: Int32Array.from(ids), from: interleave(from), to: interleave(to) };
}
