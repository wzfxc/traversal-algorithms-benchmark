/**
 * Estimates of the remaining cost from a vertex to the target.
 *
 * A heuristic is admissible if it never exceeds the true cost, and consistent if it never drops
 * by more than the weight of an edge; A* here needs the latter to be optimal. Edge lengths
 * of the road graphs are never below the great-circle distance of their ends, so `haversine` is
 * admissible and consistent. `equirectangular` slightly exceeds `haversine` (by up to about
 * 0.25% across Ukraine), so it is NOT admissible. For the `time` metric the distance is divided
 * by the largest speed in the graph, the only speed that keeps the estimate a lower bound.
 */
import { equirectangular, haversine, type Graph } from '@pathfinding/graph';
import type { HeuristicKind, Metric } from '@pathfinding/shared';

export type Heuristic = (vertex: number) => number;

export interface HeuristicDescriptor {
  /** Kind of graph the estimate makes sense on. */
  on: 'map' | 'grid' | 'any';
  /** Never exceeds the true cost (and is consistent). */
  admissible: boolean;
  /** Admissible only on a grid without diagonal steps. */
  needsStraightSteps?: true;
}

export const HEURISTICS: Readonly<Record<HeuristicKind, HeuristicDescriptor>> = {
  haversine: { on: 'map', admissible: true },
  equirectangular: { on: 'map', admissible: false },
  manhattan: { on: 'grid', admissible: true, needsStraightSteps: true },
  octile: { on: 'grid', admissible: true },
  euclidean: { on: 'grid', admissible: true },
  zero: { on: 'any', admissible: true },
};

/** Whether the heuristic can be computed on this kind of graph at all. */
export function fitsGraph(graph: Pick<Graph, 'planar'>, kind: HeuristicKind): boolean {
  const { on } = HEURISTICS[kind];
  return on === 'any' || (on === 'grid') === Boolean(graph.planar);
}

export function defaultHeuristic(graph: Graph): HeuristicKind {
  if (!graph.planar) return 'haversine';
  return graph.planar.diagonal ? 'octile' : 'manhattan';
}

/** Whether the heuristic is a lower bound of the true cost on this kind of graph. */
export function isAdmissible(graph: Graph, kind: HeuristicKind): boolean {
  const { admissible, needsStraightSteps } = HEURISTICS[kind];
  return fitsGraph(graph, kind) && admissible && !(needsStraightSteps && graph.planar?.diagonal);
}

export function createHeuristic(
  graph: Graph,
  target: number,
  metric: Metric,
  kind: HeuristicKind = defaultHeuristic(graph),
): Heuristic {
  if (kind === 'zero') return () => 0;
  if (!fitsGraph(graph, kind)) {
    throw new RangeError(`Heuristic "${kind}" does not fit this graph`);
  }
  // Without a single timed edge (a grid of walls only) there is no speed to estimate with.
  const scale = metric === 'length' ? 1 : graph.maxSpeed > 0 ? 1 / graph.maxSpeed : 0;
  const { lat, lon } = graph;
  const y = lat[target]!;
  const x = lon[target]!;

  switch (kind) {
    case 'haversine':
      return (v) => haversine(lat[v]!, lon[v]!, y, x) * scale;
    case 'equirectangular':
      return (v) => equirectangular(lat[v]!, lon[v]!, y, x) * scale;
    case 'manhattan':
      return (v) => (Math.abs(lat[v]! - y) + Math.abs(lon[v]! - x)) * scale;
    case 'octile':
      return (v) => {
        const dy = Math.abs(lat[v]! - y);
        const dx = Math.abs(lon[v]! - x);
        return (Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy)) * scale;
      };
    case 'euclidean':
      return (v) => {
        const dy = lat[v]! - y;
        const dx = lon[v]! - x;
        return Math.sqrt(dx * dx + dy * dy) * scale;
      };
  }
}
