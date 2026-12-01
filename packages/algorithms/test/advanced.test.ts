import { loadGraph } from '@pathfinding/graph/node';
import { LANDMARK_STRATEGIES, mulberry32, type Metric } from '@pathfinding/shared';
import fc from 'fast-check';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { createGrid, randomWalls } from '../../grid/src';
import {
  ALGORITHMS,
  bidijkstra,
  dijkstra,
  encodeLandmarks,
  fitsJps,
  jps,
  parseLandmarks,
  preprocessLandmarks,
  SearchWorkspace,
} from '../src';
import { landmarkHeuristic } from '../src/alt';
import { distances, expectValidPath } from './helpers';

const road = await loadGraph(
  fileURLToPath(new URL('../../../data/graphs/kopychyntsi.bin', import.meta.url)),
);
const metrics = ['length', 'time'] as const satisfies readonly Metric[];

describe('on a real road graph, every pair of 200 random ones', () => {
  it.each(metrics)('the bidirectional searches and ALT match Dijkstra (%s)', (metric) => {
    const workspace = new SearchWorkspace(road.n);
    const landmarks = preprocessLandmarks(road, { metric, count: 8 });
    const random = mulberry32(5);
    for (let i = 0; i < 200; i++) {
      const source = Math.floor(random() * road.n);
      const target = Math.floor(random() * road.n);
      const reference = dijkstra(road, source, target, { metric }, workspace);
      for (const id of ['bidijkstra', 'biastar', 'alt'] as const) {
        const options = { metric, ...(id === 'alt' && { landmarks }) };
        const result = ALGORITHMS[id].search(road, source, target, options, workspace);
        expect(result.cost, `${id} ${source} ${target}`).toBeCloseTo(reference.cost, 6);
        expectValidPath(road, result, source, target, metric);
      }
    }
  });
});

describe('landmarks', () => {
  it.each(LANDMARK_STRATEGIES)(
    'chosen by %s give a consistent, exact-at-best bound',
    (strategy) => {
      const landmarks = preprocessLandmarks(road, { metric: 'length', count: 6, strategy });
      expect(new Set(landmarks.ids).size).toBe(6);
      for (let target = 0; target < road.n; target += 17) {
        const h = landmarkHeuristic(landmarks, target);
        const real = distances(road, target, 'length', { backward: true });
        expect(h(target)).toBe(0);
        for (let v = 0; v < road.n; v++) {
          expect(h(v)).toBeLessThanOrEqual(real[v]! + 1e-6);
          for (let e = road.offsets[v]!; e < road.offsets[v + 1]!; e++) {
            expect(h(v)).toBeLessThanOrEqual(road.weights.length[e]! + h(road.targets[e]!) + 1e-6);
          }
        }
      }
    },
  );

  it('are reproducible and survive a round trip through bytes', () => {
    const options = { metric: 'time' as const, count: 3, strategy: 'avoid' as const, seed: 9 };
    const landmarks = preprocessLandmarks(road, options);
    expect(preprocessLandmarks(road, options)).toEqual(landmarks);
    const file = {
      landmarks,
      n: road.n,
      strategy: options.strategy,
      seed: options.seed,
      preprocessingMs: 12.5,
      graphSha256: 'a'.repeat(64),
    };
    expect(parseLandmarks(encodeLandmarks(file))).toEqual(file);
    expect(() => parseLandmarks(new ArrayBuffer(200))).toThrow('Not a landmark file');
  });

  it('are refused for another metric or graph', () => {
    const landmarks = preprocessLandmarks(road, { metric: 'length', count: 2 });
    const run = (graph: typeof road, metric: Metric) =>
      ALGORITHMS.alt.search(graph, 0, 1, { metric, landmarks });
    expect(() => run(road, 'time')).toThrow(RangeError);
    expect(() => run({ ...road, n: road.n - 1 }, 'length')).toThrow(RangeError);
    expect(() => ALGORITHMS.alt.search(road, 0, 1, { metric: 'length' })).toThrow('landmarks');
  });
});

describe('Jump Point Search', () => {
  const uniform = fc
    .record({ width: fc.integer({ min: 1, max: 14 }), height: fc.integer({ min: 1, max: 14 }) })
    .chain(({ width, height }) =>
      fc
        .array(fc.constantFrom(0, 0, 0, 1), {
          minLength: width * height,
          maxLength: width * height,
        })
        .map((walls) => createGrid({ width, height, diagonal: true, walls })),
    );

  it('matches Dijkstra on random uniform grids', () => {
    fc.assert(
      fc.property(
        uniform,
        fc.nat(),
        fc.nat(),
        fc.constantFrom('octile' as const, 'euclidean' as const, 'zero' as const),
        (g, a, b, heuristic) => {
          // Start and goal of a grid are free cells.
          const free = [...Array(g.n).keys()].filter((v) => !g.planar!.cells!.blocked[v]);
          fc.pre(free.length > 0);
          const source = free[a % free.length]!;
          const target = free[b % free.length]!;
          const reference = distances(g, source, 'length')[target]!;
          const result = jps(g, source, target, { metric: 'length', heuristic });
          expect(result.found).toBe(Number.isFinite(reference));
          if (!result.found) return;
          expect(result.cost).toBeCloseTo(reference, 6);
          expectValidPath(g, result, source, target, 'length');
        },
      ),
      { numRuns: 3000 },
    );
  });

  it('expands far fewer cells than A* on an open field with obstacles', () => {
    const walls = randomWalls(100, 100, 0.15, 3);
    walls[0] = 0;
    walls[walls.length - 1] = 0;
    const g = createGrid({ width: 100, height: 100, diagonal: true, walls });
    const options = { metric: 'length' as const };
    const astar = ALGORITHMS.astar.search(g, 0, g.n - 1, options);
    const result = jps(g, 0, g.n - 1, options);
    expect(result.cost).toBeCloseTo(astar.cost, 6);
    expect(result.stats.pushes).toBeLessThan(astar.stats.pushes);
  });

  it('goes nowhere from or to a wall', () => {
    const walls = [0, 1, 0, 0, 0, 0, 0, 0, 0];
    const g = createGrid({ width: 3, height: 3, diagonal: true, walls });
    for (const [source, target] of [
      [1, 8],
      [8, 1],
    ] as const) {
      expect(jps(g, source, target, { metric: 'length' }).found).toBe(false);
    }
    expect(jps(g, 1, 1, { metric: 'length' }).found).toBe(true);
  });

  it('is offered only where it is correct', () => {
    const grid = { width: 3, height: 3 };
    expect(fitsJps(createGrid({ ...grid, diagonal: true }))).toBe(true);
    expect(fitsJps(createGrid(grid))).toBe(false);
    const swamp = [1, 1, 1, 1, 5, 1, 1, 1, 1];
    expect(fitsJps(createGrid({ ...grid, diagonal: true, weights: swamp }))).toBe(false);
    expect(fitsJps(road)).toBe(false);
    expect(() => jps(road, 0, 1, { metric: 'length' })).toThrow(RangeError);
  });
});

it('bidirectional search expands fewer vertices than Dijkstra on average', () => {
  let one = 0;
  let two = 0;
  const random = mulberry32(11);
  for (let i = 0; i < 100; i++) {
    const source = Math.floor(random() * road.n);
    const target = Math.floor(random() * road.n);
    one += dijkstra(road, source, target, { metric: 'length' }).stats.expanded;
    two += bidijkstra(road, source, target, { metric: 'length' }).stats.expanded;
  }
  expect(two).toBeLessThan(one);
});
