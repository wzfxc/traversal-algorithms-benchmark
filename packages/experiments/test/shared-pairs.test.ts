import { loadGraph, readGraphMetas } from '@pathfinding/graph/node';
import { experimentConfigSchema, type Metric, type StoredConfig } from '@pathfinding/shared';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { planExperiment, runExperiment, type Pair, type PairRecord } from '../src';

const GRAPHS = fileURLToPath(new URL('../../../data/graphs/', import.meta.url));

/** Two experiments that differ in the metric, as E4 does. */
describe('experiments with different metrics', () => {
  const measure = async (
    metric: Metric,
    sampling: 'random' | 'rank',
    shared?: Pair[],
  ): Promise<PairRecord[]> => {
    const graph = await loadGraph(`${GRAPHS}kopychyntsi.bin`);
    const { graphs } = await readGraphMetas(GRAPHS);
    const planned = planExperiment(
      experimentConfigSchema.parse({
        name: metric,
        graphs: ['kopychyntsi'],
        algorithms: [{ algorithm: 'astar' }],
        metric,
        sampling,
        pairs: sampling === 'rank' ? 3 : 8,
        repeats: 1,
        warmup: 0,
      }),
      graphs,
    );
    const config: StoredConfig = shared
      ? { ...planned, plan: { ...planned.plan, pairsExperimentId: 1 } }
      : planned;
    const saved: PairRecord[] = [];
    await runExperiment(config, {
      store: {
        finishedPairs: async () => new Set(),
        savePair: async (_, pair) => void saved.push(pair),
      },
      loadGraph: async () => graph,
      sharedPairs: async () => shared!,
      collect: () => {},
    });
    return saved;
  };

  const queries = (pairs: PairRecord[]) => pairs.map((p) => [p.seq, p.source, p.target]);

  it('generate the same random pairs from the same seed', async () => {
    const length = await measure('length', 'random');
    expect(queries(await measure('time', 'random'))).toEqual(queries(length));
  });

  it('can share the pairs of one, also when sampled by rank', async () => {
    const length = await measure('length', 'rank');
    const time = await measure('time', 'rank', length);
    expect(queries(time)).toEqual(queries(length));
    // The rank is that of the metric which measures, not copied.
    expect(time.map((p) => p.optimalCost)).not.toEqual(length.map((p) => p.optimalCost));
  });

  it('do not fall back to new pairs when the shared ones are too few', async () => {
    const length = await measure('length', 'random');
    await expect(measure('time', 'random', length.slice(0, 5))).rejects.toThrow('are needed');
  });
});
