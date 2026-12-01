/**
 * The measurement itself (docs/SPEC.md, 11.2), the same for the bench CLI and for experiments
 * started from the web page. Results are handed to a store pair by pair, so that an interrupted
 * experiment continues where it stopped.
 */
import { ALGORITHMS, SearchWorkspace, type AlgorithmDescriptor } from '@pathfinding/algorithms';
import { haversine, type Graph } from '@pathfinding/graph';
import {
  COST_TOLERANCE,
  variantLabel,
  type AlgorithmId,
  type Landmarks,
  type LandmarkStrategy,
  type PlannedGraph,
  type SearchOptions,
  type StoredConfig,
  type Variant,
} from '@pathfinding/shared';

import { gridPairs } from './grids';
import { localMeasurer, type Measurer } from './measure';
import { anchorPairs, rankPairs, randomPairs, type Pair } from './pairs';
import { ConfigError } from './plan';
import { randomFor, shuffled } from './random';

/** Pairs measured between two garbage collections. */
export const BLOCK_PAIRS = 50;

export interface PairRecord {
  seq: number;
  source: number;
  target: number;
  crowDistanceM: number;
  dijkstraRank: number;
  /** Cost found by Dijkstra's algorithm; `null` if there is no path. */
  optimalCost: number | null;
}

export interface RunRecord {
  scanned: number;
  algorithm: AlgorithmId;
  options: {
    metric: SearchOptions['metric'];
    heuristic?: Variant['heuristic'];
    weight?: number;
    landmarks?: number;
  };
  timeMsMedian: number;
  timeMsSamples: number[];
  expanded: number;
  relaxed: number;
  maxFrontier: number;
  cost: number | null;
  pathNodes: number;
  pathLengthM: number;
  pathTimeS: number;
  /** cost / optimal cost; `null` if no path was found. */
  suboptimality: number | null;
  found: boolean;
}

export interface ExperimentStore {
  /** `seq` of the pairs of a graph that are already saved. */
  finishedPairs(graphId: string): Promise<ReadonlySet<number>>;
  /** Save a pair with all its runs, atomically. */
  savePair(graphId: string, pair: PairRecord, runs: RunRecord[]): Promise<void>;
}

export interface Progress {
  graphId: string;
  /** Measured pairs of this graph, those of earlier sessions included. */
  done: number;
  total: number;
}

export interface RunContext {
  store: ExperimentStore;
  loadGraph(graphId: string): Promise<Graph>;
  /** The preprocessed data of ALT; required if it is measured. */
  loadLandmarks?(
    graphId: string,
    graph: Graph,
    options: { metric: SearchOptions['metric']; count: number; strategy: LandmarkStrategy },
  ): Promise<Landmarks>;
  /** The pairs of the experiment named by `pairsFrom`, in the order of their `seq`. */
  sharedPairs?(graphId: string): Promise<Pair[]>;
  /** Collect garbage; called between blocks of pairs, never inside a measurement. */
  collect(): void;
  onProgress?(progress: Progress): void;
  /** A measurer apart from the others; without it every variant is measured in this thread. */
  createMeasurer?(input: {
    graphId: string;
    graph: Graph;
    variant: Variant;
    options: SearchOptions;
  }): Promise<Measurer>;
  /** Replaceable in tests. */
  algorithms?: Readonly<Record<AlgorithmId, AlgorithmDescriptor>>;
}

/** An algorithm that guarantees the optimum disagreed with Dijkstra: nothing can be trusted. */
export class OptimalityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OptimalityError';
  }
}

const median = (sorted: number[]): number => {
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
};

export async function runGraph(
  config: StoredConfig,
  planned: PlannedGraph,
  context: RunContext,
): Promise<void> {
  const { store, collect, algorithms = ALGORITHMS } = context;
  const finished = await store.finishedPairs(planned.id);
  if (finished.size >= planned.pairs) {
    context.onProgress?.({ graphId: planned.id, done: finished.size, total: planned.pairs });
    return;
  }

  const graph = await context.loadGraph(planned.id);
  const pairsOf = (random: () => number, count: number): Pair[] =>
    graph.planar ? gridPairs(graph, count, random) : randomPairs(graph.n, count, random);
  const { metric, seed, repeats } = config;
  const random = randomFor(seed, planned.id, 'pairs');
  const count = config.pairs ?? planned.pairs;
  let pairs: Pair[];
  if (config.plan.pairsExperimentId !== undefined) {
    pairs = (await context.sharedPairs?.(planned.id))?.slice(0, planned.pairs) ?? [];
    // Never fall back to generating: the point is that the queries are the same.
    if (pairs.length < planned.pairs) {
      throw new ConfigError(
        `Experiment ${config.plan.pairsExperimentId} has ${pairs.length} pairs of ` +
          `${planned.id}, ${planned.pairs} are needed`,
      );
    }
  } else {
    if (config.sampling === 'anchors' && !planned.anchors) {
      throw new ConfigError(`"${planned.id}" was planned without towns`);
    }
    pairs =
      config.sampling === 'anchors'
        ? anchorPairs(planned.anchors ?? [])
        : config.sampling === 'rank'
          ? rankPairs(graph, count, metric, random)
          : pairsOf(random, planned.pairs);
  }
  const pending = pairs.filter((pair) => !finished.has(pair.seq));
  // For the reference searches; measurements have workspaces of their own.
  const workspace = new SearchWorkspace(graph.n);

  // Preprocessing happens before the queries and is measured on its own.
  const landmarks = new Map<number, Landmarks>();
  for (const { landmarks: count } of config.algorithms) {
    if (count === undefined || landmarks.has(count)) continue;
    if (!context.loadLandmarks) throw new ConfigError('ALT needs landmarks');
    const strategy = config.landmarkStrategy;
    landmarks.set(
      count,
      await context.loadLandmarks(planned.id, graph, { metric, count, strategy }),
    );
  }

  // The reference of every pending pair: Dijkstra's cost and the number of vertices it expands.
  const references = pending.map(({ source, target }) => {
    const reference = algorithms.dijkstra.search(graph, source, target, { metric }, workspace);
    return { found: reference.found, cost: reference.cost, expanded: reference.stats.expanded };
  });

  const measured: { variant: Variant; optimal: boolean; measurer: Measurer }[] = [];
  try {
    for (const variant of config.algorithms) {
      const options: SearchOptions = {
        metric,
        heuristic: variant.heuristic,
        weight: variant.weight,
        landmarks: variant.landmarks === undefined ? undefined : landmarks.get(variant.landmarks),
        trace: 'none',
      };
      const algorithm = algorithms[variant.algorithm];
      const measurer = context.createMeasurer
        ? await context.createMeasurer({ graphId: planned.id, graph, variant, options })
        : localMeasurer({
            graph,
            search: algorithm.search,
            options,
            repeats,
            collect: () => {},
            workspace,
          });
      measured.push({ variant, optimal: algorithm.isOptimal(graph, options), measurer });
    }

    const warmUp = pairsOf(randomFor(seed, planned.id, 'warmup'), config.warmup);
    for (const { measurer } of measured) await measurer.warmUp(warmUp);

    for (const [index, pair] of pending.entries()) {
      if (index % BLOCK_PAIRS === 0) {
        collect();
        for (const { measurer } of measured) await measurer.collect();
      }
      const { source, target } = pair;
      const reference = references[index]!;
      // Seeded by the pair, not by the position in the session: a continued run keeps the order.
      const order = shuffled(measured, randomFor(seed, planned.id, 'order', pair.seq));

      const runs: RunRecord[] = [];
      // One at a time: an isolate works only while the others wait.
      for (const { variant, optimal, measurer } of order) {
        const result = await measurer.measure({ source, target });
        const agrees =
          result.found === reference.found &&
          (!result.found ||
            Math.abs(result.cost - reference.cost) <= COST_TOLERANCE * Math.max(1, reference.cost));
        if (optimal && !agrees) {
          throw new OptimalityError(
            `${variantLabel(variant)} on ${planned.id}, ${source} -> ${target} (${metric}): ` +
              `cost ${result.cost}, Dijkstra ${reference.cost}`,
          );
        }
        const { samples, found, cost, ...counters } = result;
        runs.push({
          ...counters,
          algorithm: variant.algorithm,
          options: {
            metric,
            heuristic: variant.heuristic,
            weight: variant.weight,
            landmarks: variant.landmarks,
          },
          timeMsMedian: median([...samples].sort((a, b) => a - b)),
          timeMsSamples: samples,
          cost: found ? cost : null,
          suboptimality: !found ? null : reference.cost > 0 ? cost / reference.cost : 1,
          found,
        });
      }

      // Straight lines: metres on a map, cells on a grid.
      const apart = graph.planar
        ? Math.hypot(
            graph.lat[source]! - graph.lat[target]!,
            graph.lon[source]! - graph.lon[target]!,
          )
        : haversine(graph.lat[source]!, graph.lon[source]!, graph.lat[target]!, graph.lon[target]!);
      await store.savePair(
        planned.id,
        {
          seq: pair.seq,
          source,
          target,
          crowDistanceM: apart,
          dijkstraRank: pair.rank ?? reference.expanded,
          optimalCost: reference.found ? reference.cost : null,
        },
        runs,
      );
      context.onProgress?.({
        graphId: planned.id,
        done: finished.size + index + 1,
        total: planned.pairs,
      });
    }
  } finally {
    for (const { measurer } of measured) await measurer.close();
  }
}

/** Measure the graphs one after another, so that only one is in memory. */
export async function runExperiment(config: StoredConfig, context: RunContext): Promise<void> {
  for (const planned of config.plan.graphs) await runGraph(config, planned, context);
}
