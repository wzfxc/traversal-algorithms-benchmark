import { dijkstra } from '@pathfinding/algorithms';
import {
  experimentConfigSchema,
  parseGridId,
  type ExperimentConfigInput,
} from '@pathfinding/shared';
import { describe, expect, it } from 'vitest';

import {
  buildGridGraph,
  gridPairs,
  largestRegion,
  planExperiment,
  randomFor,
  runExperiment,
  type PairRecord,
  type RunRecord,
} from '../src';

const plan = (extra: Partial<ExperimentConfigInput> = {}) =>
  planExperiment(
    experimentConfigSchema.parse({
      name: 'grids',
      graphs: ['grid-random-40x30-d35-s1', 'grid-maze-21x21-s2'],
      algorithms: ['dijkstra', 'astar', 'jps'].map((algorithm) => ({ algorithm })),
      pairs: 15,
      repeats: 1,
      warmup: 2,
      ...extra,
    }),
    [],
  );

describe('grids of experiments', () => {
  it('are named by what generates them', () => {
    expect(parseGridId('grid-random-256x128-d20-s7')).toEqual({
      type: 'random',
      width: 256,
      height: 128,
      density: 20,
      seed: 7,
    });
    expect(parseGridId('grid-maze-31x31-s1')?.type).toBe('maze');
    for (const bad of ['grid-random-1x5-d20-s1', 'grid-random-5x5-d95-s1', 'grid-x', 'lviv']) {
      expect(parseGridId(bad), bad).toBeUndefined();
    }
    expect(buildGridGraph('grid-random-40x30-d35-s1')).toEqual(
      buildGridGraph('grid-random-40x30-d35-s1'),
    );
  });

  it('take their pairs from the largest connected region', () => {
    const grid = buildGridGraph('grid-random-40x40-d40-s5');
    const region = new Set(largestRegion(grid));
    expect(region.size).toBeGreaterThan(1);
    for (const { source, target } of gridPairs(grid, 50, randomFor(1, 'p'))) {
      expect(region.has(source) && region.has(target)).toBe(true);
      expect(dijkstra(grid, source, target, { metric: 'length' }).found).toBe(true);
    }
  });

  it('are planned with grid heuristics and refuse what does not fit', () => {
    const planned = plan();
    expect(planned.plan.graphs.map((g) => [g.kind, g.nodes, g.pairs])).toEqual([
      ['grid', 1200, 15],
      ['grid', 441, 15],
    ]);
    expect(planned.algorithms[1]).toEqual({ algorithm: 'astar', heuristic: 'octile' });
    expect(() => plan({ metric: 'time' })).toThrow('length');
    expect(() => plan({ sampling: 'rank' })).toThrow('random pairs');
    expect(() => plan({ graphs: ['grid-maze-9x9-s1', 'lviv'] })).toThrow('mixed');
    expect(() => plan({ algorithms: [{ algorithm: 'alt' }] })).toThrow('grid graphs');
    expect(() => plan({ algorithms: [{ algorithm: 'astar', heuristic: 'haversine' }] })).toThrow(
      'does not fit',
    );
  });

  it('are measured, JPS against A* by scanned cells', async () => {
    const saved: { pair: PairRecord; runs: RunRecord[] }[] = [];
    await runExperiment(plan(), {
      store: {
        finishedPairs: async () => new Set(),
        savePair: async (_, pair, runs) => void saved.push({ pair, runs }),
      },
      loadGraph: async (id) => buildGridGraph(id),
      collect: () => {},
    });
    expect(saved).toHaveLength(30);
    for (const { pair, runs } of saved) {
      // Straight distance in cells: never more than the path.
      expect(pair.crowDistanceM).toBeLessThanOrEqual(pair.optimalCost! + 1e-6);
      expect(runs.every((r) => r.found && r.suboptimality! < 1 + 1e-9)).toBe(true);
      const jps = runs.find((r) => r.algorithm === 'jps')!;
      const astar = runs.find((r) => r.algorithm === 'astar')!;
      expect(astar.scanned).toBe(astar.relaxed);
      expect(jps.scanned).toBeGreaterThanOrEqual(jps.expanded - 1);
    }
  });
});
