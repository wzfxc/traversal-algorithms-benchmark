import { fileURLToPath } from 'node:url';

import { loadGraph } from '@pathfinding/graph/node';
import { createGrid } from '../../grid/src';
import { describe, expect, it } from 'vitest';

import { ALGORITHMS, createHeuristic, defaultHeuristic, HEURISTICS, isAdmissible } from '../src';
import { distances } from './helpers';

const road = await loadGraph(
  fileURLToPath(new URL('../../../data/graphs/kopychyntsi.bin', import.meta.url)),
);

describe('haversine on a real road graph (Kopychyntsi)', () => {
  it.each(['length', 'time'] as const)('is admissible and consistent for %s', (metric) => {
    for (let target = 0; target < road.n; target += 7) {
      const h = createHeuristic(road, target, metric, 'haversine');
      const real = distances(road, target, metric, { backward: true });
      for (let v = 0; v < road.n; v++) {
        expect(h(v)).toBeLessThanOrEqual(real[v]! + 1e-6);
        for (let e = road.offsets[v]!; e < road.offsets[v + 1]!; e++) {
          expect(h(v)).toBeLessThanOrEqual(road.weights[metric][e]! + h(road.targets[e]!) + 1e-6);
        }
      }
    }
  });

  it('makes A* expand no more vertices than Dijkstra and find the same cost', () => {
    for (let source = 0; source < road.n; source += 11) {
      const target = (source * 31 + 5) % road.n;
      const reference = ALGORITHMS.dijkstra.search(road, source, target, { metric: 'length' });
      const result = ALGORITHMS.astar.search(road, source, target, { metric: 'length' });
      expect(result.cost).toBeCloseTo(reference.cost, 6);
      expect(result.stats.expanded).toBeLessThanOrEqual(reference.stats.expanded);
    }
  });
});

describe('admissible grid heuristics are consistent', () => {
  it.each([false, true])('on a grid with diagonal = %s and swamps', (diagonal) => {
    const weights = Array.from({ length: 36 }, (_, i) => (i % 5 === 0 ? 4 : 1));
    const g = createGrid({ width: 6, height: 6, diagonal, weights });
    for (const kind of ['manhattan', 'octile', 'euclidean'] as const) {
      if (!isAdmissible(g, kind)) continue;
      for (let target = 0; target < g.n; target++) {
        const h = createHeuristic(g, target, 'length', kind);
        for (let v = 0; v < g.n; v++) {
          for (let e = g.offsets[v]!; e < g.offsets[v + 1]!; e++) {
            expect(h(v)).toBeLessThanOrEqual(g.weights.length[e]! + h(g.targets[e]!) + 1e-9);
          }
        }
      }
    }
  });
});

describe('which heuristic guarantees what', () => {
  const straight = createGrid({ width: 3, height: 3 });
  const diagonal = createGrid({ width: 3, height: 3, diagonal: true });

  it('picks a default that suits the graph', () => {
    expect([road, straight, diagonal].map(defaultHeuristic)).toEqual([
      'haversine',
      'manhattan',
      'octile',
    ]);
  });

  it('knows the inadmissible cases', () => {
    expect(HEURISTICS.equirectangular.admissible).toBe(false);
    expect(isAdmissible(road, 'equirectangular')).toBe(false);
    expect(isAdmissible(diagonal, 'manhattan')).toBe(false);
    expect(isAdmissible(straight, 'manhattan')).toBe(true);
    expect(ALGORITHMS.astar.isOptimal(road, { metric: 'length' })).toBe(true);
    expect(
      ALGORITHMS.astar.isOptimal(road, { metric: 'length', heuristic: 'equirectangular' }),
    ).toBe(false);
    expect(ALGORITHMS.wastar.isOptimal(road, { metric: 'length' })).toBe(false);
    expect(ALGORITHMS.wastar.isOptimal(road, { metric: 'length', weight: 1 })).toBe(true);
  });

  it('refuses a map heuristic on a grid and the reverse', () => {
    expect(() => createHeuristic(straight, 0, 'length', 'haversine')).toThrow(/does not fit/);
    expect(() => createHeuristic(road, 0, 'length', 'octile')).toThrow(/does not fit/);
    expect(createHeuristic(road, 0, 'length', 'zero')(3)).toBe(0);
  });
});
