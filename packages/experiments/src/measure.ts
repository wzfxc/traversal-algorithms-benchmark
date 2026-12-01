/**
 * Measuring one variant of an algorithm: warm it up, time its searches, collect its garbage.
 * The same code runs in the thread of the caller (tests) and in the isolate of the variant
 * (`isolate.ts`).
 */
import { SearchWorkspace, type PathfindingAlgorithm } from '@pathfinding/algorithms';
import type { Graph } from '@pathfinding/graph';
import type { SearchOptions, SearchResult } from '@pathfinding/shared';

export interface Measurement {
  /** Time of every repeat, ms. */
  samples: number[];
  found: boolean;
  cost: number;
  expanded: number;
  relaxed: number;
  scanned: number;
  maxFrontier: number;
  pathNodes: number;
  pathLengthM: number;
  pathTimeS: number;
}

export interface QueryEnds {
  source: number;
  target: number;
}

export interface Measurer {
  /** Run the pairs once, so that V8 compiles the hot code. */
  warmUp(pairs: readonly QueryEnds[]): Promise<void>;
  /** Time the search of one pair, `repeats` times. */
  measure(ends: QueryEnds): Promise<Measurement>;
  /** Collect garbage; between blocks of pairs, never inside a measurement. */
  collect(): Promise<void>;
  close(): Promise<void>;
}

export interface LocalMeasurerInput {
  graph: Graph;
  search: PathfindingAlgorithm;
  options: SearchOptions;
  repeats: number;
  collect(): void;
  workspace?: SearchWorkspace;
}

export function localMeasurer({
  graph,
  search,
  options,
  repeats,
  collect,
  workspace = new SearchWorkspace(graph.n),
}: LocalMeasurerInput): Measurer {
  return {
    async warmUp(pairs) {
      for (const { source, target } of pairs) search(graph, source, target, options, workspace);
    },
    async measure({ source, target }) {
      const samples: number[] = [];
      let result!: SearchResult;
      for (let repeat = 0; repeat < repeats; repeat++) {
        // The time is taken around the call, not by the algorithm itself.
        const started = process.hrtime.bigint();
        result = search(graph, source, target, options, workspace);
        samples.push(Number(process.hrtime.bigint() - started) / 1e6);
      }
      const { stats } = result;
      return {
        samples,
        found: result.found,
        cost: result.cost,
        expanded: stats.expanded,
        relaxed: stats.relaxed,
        scanned: stats.scanned,
        maxFrontier: stats.maxFrontier,
        pathNodes: stats.pathNodes,
        pathLengthM: result.pathLengthMeters,
        pathTimeS: result.pathTimeSeconds,
      };
    },
    async collect() {
      collect();
    },
    async close() {},
  };
}
