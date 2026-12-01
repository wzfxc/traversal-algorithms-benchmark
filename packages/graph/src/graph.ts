import type { Metric } from '@pathfinding/shared';

/**
 * A directed graph in CSR (Compressed Sparse Row) form: the outgoing edges of vertex `v`
 * are the indices `offsets[v] .. offsets[v + 1] - 1` of `targets` and of the weight arrays.
 */
export interface Graph {
  /** Number of vertices. */
  n: number;
  /** Number of directed edges. */
  m: number;
  lat: Float64Array;
  lon: Float64Array;
  offsets: Int32Array;
  targets: Int32Array;
  weights: {
    /** Metres. */
    length: Float32Array;
    /** Seconds. */
    time: Float32Array;
  };
  /** Largest length / time over all edges, in m/s. Keeps the time heuristic admissible. */
  maxSpeed: number;
  /** Set for grids: `lat` is the row, `lon` the column. Absent for maps. */
  planar?: {
    diagonal: boolean;
    /** Set by grids, for Jump Point Search, which works on cells rather than edges. */
    cells?: {
      width: number;
      /** Non-zero means wall; row by row. */
      blocked: Uint8Array;
      /** Every cell costs the same to enter. */
      uniform: boolean;
    };
  };
  /** Transposed graph; `edge[i]` is the forward edge index, used to look up weights. */
  reverse?: { offsets: Int32Array; sources: Int32Array; edge: Int32Array };
  /** Intermediate points of edge `e`: pairs `offsets[e] .. offsets[e + 1] - 1` of `coords`. */
  geometry?: { offsets: Int32Array; /** lon, lat, lon, lat, ... */ coords: Float32Array };
}

export function getWeights(graph: Graph, metric: Metric): Float32Array {
  return graph.weights[metric];
}
