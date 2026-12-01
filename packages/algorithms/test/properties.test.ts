import { createGrid } from '../../grid/src';
import type { AlgorithmId, HeuristicKind, SearchOptions } from '@pathfinding/shared';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { ALGORITHMS, preprocessLandmarks, SearchWorkspace } from '../src';
import type { Graph } from '@pathfinding/graph';
import { distances, expectValidPath, roadGraph } from './helpers';

const ids = Object.keys(ALGORITHMS) as AlgorithmId[];
const metric = fc.constantFrom('length' as const, 'time' as const);

/** Every algorithm with every heuristic that is meaningful on the graph. */
function check(
  g: Graph,
  source: number,
  target: number,
  options: SearchOptions,
  heuristics: HeuristicKind[],
  workspace: SearchWorkspace,
): void {
  const reference = distances(g, source, options.metric)[target]!;
  const hops = distances(g, source, options.metric, { unit: true })[target]!;
  const reachable = Number.isFinite(reference);

  const landmarks = preprocessLandmarks(g, {
    metric: options.metric,
    count: 1 + (source % 4),
    strategy: target % 2 ? 'avoid' : 'farthest',
    seed: source + target,
  });

  for (const id of ids) {
    const { search, usesHeuristic, usesWeight, isOptimal, supports } = ALGORITHMS[id];
    if (!supports(g)) continue;
    for (const heuristic of usesHeuristic ? heuristics : [undefined]) {
      for (const weight of usesWeight ? [1, 1.5, 3] : [undefined]) {
        const full = { ...options, heuristic, weight, landmarks };
        const result = search(g, source, target, full, workspace);
        const label = `${id} ${heuristic} ${weight}`;

        expect(result.found, label).toBe(reachable);
        if (!reachable) continue;
        expectValidPath(g, result, source, target, options.metric);
        const slack = 1e-9 * (1 + reference);
        expect(result.cost, label).toBeGreaterThanOrEqual(reference - slack);
        if (isOptimal(g, full)) {
          expect(result.cost, label).toBeLessThanOrEqual(reference + slack);
        }
        if (id === 'wastar' && heuristic !== 'equirectangular' && heuristic !== 'manhattan') {
          expect(result.cost, label).toBeLessThanOrEqual(weight! * reference + slack);
        }
        if (id === 'bfs') expect(result.path.length - 1, label).toBe(hops);
      }
    }
  }
}

describe('all algorithms against Bellman-Ford', () => {
  it('on random road graphs', () => {
    fc.assert(
      fc.property(roadGraph, fc.nat(), fc.nat(), metric, (g, a, b, m) => {
        check(
          g,
          a % g.n,
          b % g.n,
          { metric: m },
          ['haversine', 'equirectangular', 'zero'],
          new SearchWorkspace(g.n),
        );
      }),
      { numRuns: 200 },
    );
  });

  it('on random grids with walls and swamps', () => {
    const grid = fc
      .record({
        width: fc.integer({ min: 1, max: 9 }),
        height: fc.integer({ min: 1, max: 9 }),
        diagonal: fc.boolean(),
        seed: fc.nat(),
      })
      .chain(({ width, height, diagonal }) =>
        fc
          .record({
            walls: fc.array(fc.constantFrom(0, 0, 0, 1), {
              minLength: width * height,
              maxLength: width * height,
            }),
            weights: fc.array(fc.constantFrom(1, 1, 1, 5), {
              minLength: width * height,
              maxLength: width * height,
            }),
          })
          .map(({ walls, weights }) => createGrid({ width, height, diagonal, walls, weights })),
      );
    fc.assert(
      fc.property(grid, fc.nat(), fc.nat(), (g, a, b) => {
        check(
          g,
          a % g.n,
          b % g.n,
          { metric: 'length' },
          ['manhattan', 'octile', 'euclidean', 'zero'],
          new SearchWorkspace(g.n),
        );
      }),
      { numRuns: 150 },
    );
  });
});
