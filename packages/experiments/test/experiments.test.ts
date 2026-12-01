import { ALGORITHMS, dijkstra } from '@pathfinding/algorithms';
import type { Graph } from '@pathfinding/graph';
import { loadGraph, readGraphMetas, type GraphMeta } from '@pathfinding/graph/node';
import { experimentConfigSchema, type ExperimentConfigInput } from '@pathfinding/shared';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  ConfigError,
  csvLine,
  OptimalityError,
  planExperiment,
  randomFor,
  randomPairs,
  anchorPairs,
  rankPairs,
  ranksOf,
  runExperiment,
  type ExperimentStore,
  type PairRecord,
  type RunContext,
  type RunRecord,
} from '../src';

const GRAPHS = fileURLToPath(new URL('../../../data/graphs/', import.meta.url));

let graph: Graph;
let meta: GraphMeta;

beforeAll(async () => {
  graph = await loadGraph(`${GRAPHS}kopychyntsi.bin`);
  meta = (await readGraphMetas(GRAPHS)).graphs.find((g) => g.id === 'kopychyntsi')!;
});

const plan = (extra: Partial<ExperimentConfigInput> = {}, metas = [meta]) =>
  planExperiment(
    experimentConfigSchema.parse({
      name: 'test',
      graphs: ['kopychyntsi'],
      algorithms: [{ algorithm: 'dijkstra' }, { algorithm: 'astar' }, { algorithm: 'dfs' }],
      pairs: 7,
      repeats: 3,
      warmup: 2,
      ...extra,
    }),
    metas,
  );

interface Saved {
  pair: PairRecord;
  runs: RunRecord[];
}

function memoryStore(saved = new Map<number, Saved>(), stopAfter = Infinity) {
  let written = 0;
  const store: ExperimentStore = {
    finishedPairs: async () => new Set(saved.keys()),
    savePair: async (_, pair, runs) => {
      if (written === stopAfter) throw new Error('interrupted');
      if (saved.has(pair.seq)) throw new Error('measured twice');
      written++;
      saved.set(pair.seq, { pair, runs });
    },
  };
  return { store, saved, written: () => written };
}

const context = (store: ExperimentStore, extra: Partial<RunContext> = {}): RunContext => ({
  store,
  loadGraph: async () => graph,
  collect: () => {},
  ...extra,
});

describe('planExperiment', () => {
  it('takes the number of pairs from the kind of the graph', () => {
    const kinds = ['city', 'oblast', 'national', 'union', 'full'] as const;
    const metas = kinds.map((kind) => ({ ...meta, id: kind, kind }));
    const planned = plan({ graphs: [...kinds], pairs: undefined }, metas).plan.graphs;
    expect(planned.map((g) => g.pairs)).toEqual([1000, 1000, 1000, 300, 300]);
    const minimal = { name: 'a', graphs: ['city'], algorithms: [{ algorithm: 'bfs' }] };
    expect(experimentConfigSchema.parse(minimal)).toMatchObject({ repeats: 5, seed: 42 });
  });

  it('skips partial graphs unless asked to include them', () => {
    const metas = [meta, { ...meta, id: 'half', partial: true }];
    const graphs = ['half', 'kopychyntsi'];
    const skipped = plan({ graphs }, metas).plan;
    expect(skipped.graphs.map((g) => g.id)).toEqual(['kopychyntsi']);
    expect(skipped.skippedPartial).toEqual(['half']);
    expect(plan({ graphs, includePartial: true }, metas).plan.graphs).toHaveLength(2);
    expect(() => plan({ graphs: ['half'] }, metas)).toThrow(ConfigError);
  });

  it('makes the options explicit and rejects what cannot be measured', () => {
    const algorithms = [
      { algorithm: 'astar' as const },
      { algorithm: 'wastar' as const },
      { algorithm: 'bfs' as const, weight: 2 },
    ];
    expect(plan({ algorithms }).algorithms).toEqual([
      { algorithm: 'astar', heuristic: 'haversine' },
      { algorithm: 'wastar', heuristic: 'haversine', weight: 1.5 },
      { algorithm: 'bfs' },
    ]);
    expect(() => plan({ graphs: ['nowhere'] })).toThrow('Unknown graph');
    expect(() => plan({ algorithms: [{ algorithm: 'astar', heuristic: 'octile' }] })).toThrow(
      'does not fit',
    );
    expect(() =>
      plan({ algorithms: [{ algorithm: 'astar' }, { algorithm: 'astar', weight: 2 }] }),
    ).toThrow('twice');
  });
});

describe('pairs', () => {
  it('are reproducible, and a longer sequence starts with the shorter one', () => {
    const pairs = (count: number, seed = 1) =>
      randomPairs(graph.n, count, randomFor(seed, 'g', 'pairs'));
    expect(pairs(50).slice(0, 10)).toEqual(pairs(10));
    expect(pairs(10, 2)).not.toEqual(pairs(10));
    expect(pairs(500).every((p) => p.source !== p.target && p.target < graph.n)).toBe(true);
  });

  it('by rank have a target that Dijkstra expands as number 2^k', () => {
    expect(ranksOf(168)).toEqual([64, 128]);
    for (const metric of ['length', 'time'] as const) {
      const pairs = rankPairs(graph, 5, metric, randomFor(1, 'g'));
      expect(pairs.map((p) => p.seq)).toEqual([...Array(10).keys()]);
      for (const { source, target, rank } of pairs) {
        expect(dijkstra(graph, source, target, { metric }).stats.expanded).toBe(rank);
      }
    }
  });
});

describe('runExperiment', () => {
  it('measures every algorithm on every pair, in a shuffled order', async () => {
    const { store, saved } = memoryStore();
    let collected = 0;
    await runExperiment(plan(), context(store, { collect: () => collected++ }));

    expect(collected).toBe(1);
    expect(saved.size).toBe(7);
    const orders = new Set<string>();
    for (const { pair, runs } of saved.values()) {
      orders.add(runs.map((r) => r.algorithm).join());
      expect(runs).toHaveLength(3);
      for (const run of runs) {
        expect(run.timeMsSamples).toHaveLength(3);
        expect(run.timeMsMedian).toBe([...run.timeMsSamples].sort((a, b) => a - b)[1]);
        expect(run.options.metric).toBe('length');
        expect(run.suboptimality).toBeGreaterThan(1 - 1e-9);
        if (run.algorithm === 'dijkstra') {
          expect(run.cost).toBe(pair.optimalCost);
          expect(run.expanded).toBe(pair.dijkstraRank);
        }
      }
      expect(pair.crowDistanceM).toBeGreaterThan(0);
    }
    expect(orders.size).toBeGreaterThan(1);
  });

  it('continues an interrupted run with the same pairs and order', async () => {
    const complete = memoryStore();
    await runExperiment(plan(), context(complete.store));

    const saved = new Map<number, Saved>();
    await expect(runExperiment(plan(), context(memoryStore(saved, 3).store))).rejects.toThrow(
      'interrupted',
    );
    expect(saved.size).toBe(3);
    const rest = memoryStore(saved);
    await runExperiment(plan(), context(rest.store));
    expect(rest.written()).toBe(4);

    const shape = (store: Map<number, Saved>) =>
      [...store.values()].map(({ pair, runs }) => [
        pair,
        runs.map((r) => [r.algorithm, r.cost, r.expanded]),
      ]);
    expect(shape(saved)).toEqual(shape(complete.saved));

    // Nothing left: the graph is not even loaded.
    await runExperiment(
      plan(),
      context(memoryStore(saved).store, { loadGraph: () => Promise.reject(new Error('loaded')) }),
    );
  });

  it('stops when an optimal algorithm disagrees with Dijkstra', async () => {
    const { store, saved } = memoryStore();
    const broken = {
      ...ALGORITHMS,
      astar: { ...ALGORITHMS.astar, search: ALGORITHMS.dfs.search },
    };
    await expect(
      runExperiment(plan({ pairs: 30 }), context(store, { algorithms: broken })),
    ).rejects.toThrow(OptimalityError);
    expect(saved.size).toBeLessThan(30);
  });

  it('does not require the optimum of an inadmissible heuristic', async () => {
    const { store, saved } = memoryStore();
    const algorithms = [{ algorithm: 'astar' as const, heuristic: 'equirectangular' as const }];
    await runExperiment(plan({ algorithms }), context(store));
    expect(saved.size).toBe(7);
  });

  it('takes every pair of towns with anchors sampling', async () => {
    expect(anchorPairs([5, 9, 5, 2]).map((p) => [p.source, p.target])).toEqual([
      [5, 9],
      [5, 2],
      [9, 5],
      [9, 2],
      [5, 2],
    ]);
    const { store, saved } = memoryStore();
    const towns = [3, 40, 90, 120].map((vertex) => ({
      name_uk: 'town',
      population: null,
      vertex,
      oblast_centre: vertex < 50,
    }));
    expect(() => plan({ sampling: 'anchors' })).toThrow(/no pair of towns/);
    const config = plan({ sampling: 'anchors' }, [{ ...meta, anchors: towns } as GraphMeta]);
    expect(config.plan.graphs[0]!.pairs).toBe(6);
    expect(config.plan.graphs[0]!.centres).toEqual([3, 40]);
    await runExperiment(config, context(store));
    expect(saved.size).toBe(config.plan.graphs[0]!.pairs);
  });

  it('samples by Dijkstra rank', async () => {
    const { store, saved } = memoryStore();
    const config = plan({ sampling: 'rank', pairs: 3 });
    expect(config.plan.graphs[0]!.pairs).toBe(6);
    await runExperiment(config, context(store));
    expect([...saved.values()].map((s) => s.pair.dijkstraRank).sort((a, b) => a - b)).toEqual([
      64, 64, 64, 128, 128, 128,
    ]);
  });
});

it('writes CSV fields with samples and missing values', () => {
  const line = csvLine({ graph_id: 'a,"b"', time_ms_samples: [1, 2], cost: null } as never);
  expect(line).toContain('"a,""b"""');
  expect(line).toContain(',1;2,');
});
