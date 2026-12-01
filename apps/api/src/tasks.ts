/** What the main thread asks a search worker to do, and what comes back. */
import type { GridDefinition } from '@pathfinding/grid';
import type { LandmarkRequest } from '@pathfinding/algorithms/node';
import type {
  AlgorithmId,
  Landmarks,
  Metric,
  SearchOptions,
  SearchResult,
} from '@pathfinding/shared';

export interface Run {
  algorithm: AlgorithmId;
  options: SearchOptions;
}

export type SearchTask = {
  source: number;
  target: number;
  runs: Run[];
} &
  /** `graphKey` is different for every load of a graph into memory. */
  (
    | {
        type: 'road';
        graphKey: string;
        buffer: SharedArrayBuffer;
        maxSpeed: number;
        /** For ALT: views over shared memory, which is not copied. */
        landmarks?: Partial<Record<Metric, { key: string; data: Landmarks }>>;
      }
    | { type: 'grid'; grid: GridDefinition }
  );

/** Compute the landmarks of a graph and write them to the cache on disk. */
export interface PreprocessTask {
  type: 'preprocess';
  graphKey: string;
  buffer: SharedArrayBuffer;
  maxSpeed: number;
  request: LandmarkRequest;
}

export interface RunOutput {
  result: SearchResult;
  optimal: boolean;
  /** `[lon, lat]` along the road geometry; absent for grids. */
  coordinates?: [number, number][];
}
