import { graphFromEdges, haversine, type Graph } from '@pathfinding/graph';
import type { Metric, SearchResult } from '@pathfinding/shared';
import fc from 'fast-check';
import { expect } from 'vitest';

/** Hand-made graph: edges are [from, to, length, time?]. Vertices lie on one point of the map. */
export function graph(n: number, edges: [number, number, number, number?][]): Graph {
  const zero = new Array<number>(n).fill(0);
  return graphFromEdges(
    { lat: zero, lon: zero },
    edges.map(([from, to, length, time]) => ({ from, to, length, time })),
  );
}

/**
 * Independent reference (Bellman-Ford): distances from `source`, or to it if `backward`.
 * `unit` counts edges instead of adding weights.
 */
export function distances(
  g: Graph,
  source: number,
  metric: Metric,
  { backward = false, unit = false } = {},
): Float64Array {
  const dist = new Float64Array(g.n).fill(Infinity);
  dist[source] = 0;
  for (let changed = true; changed;) {
    changed = false;
    for (let v = 0; v < g.n; v++) {
      for (let e = g.offsets[v]!; e < g.offsets[v + 1]!; e++) {
        const [from, to] = backward ? [g.targets[e]!, v] : [v, g.targets[e]!];
        const candidate = dist[from]! + (unit ? 1 : g.weights[metric][e]!);
        if (candidate < dist[to]!) {
          dist[to] = candidate;
          changed = true;
        }
      }
    }
  }
  return dist;
}

/** The path starts and ends right, follows edges, and its totals are those of such edges. */
export function expectValidPath(
  g: Graph,
  result: SearchResult,
  source: number,
  target: number,
  metric: Metric,
): void {
  expect(result.path[0]).toBe(source);
  expect(result.path[result.path.length - 1]).toBe(target);
  expect(result.stats.pathNodes).toBe(result.path.length);
  expect(result.pathEdges.length).toBe(result.path.length - 1);
  result.pathEdges.forEach((e, i) => {
    const from = result.path[i]!;
    expect(e >= g.offsets[from]! && e < g.offsets[from + 1]!).toBe(true);
    expect(g.targets[e]).toBe(result.path[i + 1]);
  });
  let cheapest = 0;
  let dearest = 0;
  for (let i = 1; i < result.path.length; i++) {
    const from = result.path[i - 1]!;
    const costs: number[] = [];
    for (let e = g.offsets[from]!; e < g.offsets[from + 1]!; e++) {
      if (g.targets[e] === result.path[i]) costs.push(g.weights[metric][e]!);
    }
    expect(costs.length, `no edge ${from} -> ${result.path[i]}`).toBeGreaterThan(0);
    cheapest += Math.min(...costs);
    dearest += Math.max(...costs);
  }
  expect(result.cost).toBeGreaterThanOrEqual(cheapest * (1 - 1e-12));
  expect(result.cost).toBeLessThanOrEqual(dearest * (1 + 1e-12));
  expect(result.cost).toBe(metric === 'length' ? result.pathLengthMeters : result.pathTimeSeconds);
}

/**
 * Random road-like graphs: points in a few kilometres, edges at least as long as the straight
 * line between their ends, with their own speeds. Coinciding points give zero-length edges.
 */
export const roadGraph = fc
  .record({
    points: fc.array(fc.tuple(fc.integer({ min: 0, max: 20 }), fc.integer({ min: 0, max: 20 })), {
      minLength: 2,
      maxLength: 25,
    }),
    edges: fc.array(
      fc.record({
        from: fc.nat(),
        to: fc.nat(),
        detour: fc.constantFrom(1, 1, 1.01, 1.5, 3),
        speed: fc.integer({ min: 3, max: 36 }),
      }),
      { maxLength: 90 },
    ),
  })
  .map(({ points, edges }) => {
    const lat = points.map(([y]) => 50 + y / 500);
    const lon = points.map(([, x]) => 30 + x / 500);
    return graphFromEdges(
      { lat, lon },
      edges.map(({ from, to, detour, speed }) => {
        const a = from % points.length;
        const b = to % points.length;
        const length = haversine(lat[a]!, lon[a]!, lat[b]!, lon[b]!) * detour;
        return { from: a, to: b, length, time: length / speed };
      }),
    );
  });
