/** What the main thread asks a search worker to do, and what comes back. */
import type { GridDefinition } from '@pathfinding/grid';
import type { AlgorithmId, SearchOptions, SearchResult } from '@pathfinding/shared';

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
    | { type: 'road'; graphKey: string; buffer: SharedArrayBuffer; maxSpeed: number }
    | { type: 'grid'; grid: GridDefinition }
  );

export interface RunOutput {
  result: SearchResult;
  optimal: boolean;
  /** `[lon, lat]` along the road geometry; absent for grids. */
  coordinates?: [number, number][];
}
