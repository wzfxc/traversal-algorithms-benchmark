/** Build a graph in memory: for grids and for hand-made graphs in tests. */
import type { Graph } from './graph';

export interface EdgeInput {
  from: number;
  to: number;
  length: number;
  /** Defaults to `length`. */
  time?: number;
}

const float = new Float32Array(1);
const bits = new Int32Array(float.buffer);

/** Smallest float32 not below a non-negative value, so that rounding never lowers a weight. */
export function float32NotBelow(value: number): number {
  float[0] = value;
  if (float[0] < value) bits[0]!++;
  return float[0]!;
}

export function graphFromEdges(
  coordinates: { lat: ArrayLike<number>; lon: ArrayLike<number> },
  edges: readonly EdgeInput[],
  planar?: Graph['planar'],
): Graph {
  const n = coordinates.lat.length;
  const m = edges.length;
  const offsets = new Int32Array(n + 1);
  const reverseOffsets = new Int32Array(n + 1);
  for (const { from, to, length, time = length } of edges) {
    if (!(from >= 0 && from < n && to >= 0 && to < n)) throw new RangeError('Unknown vertex');
    if (!(length >= 0 && time >= 0)) throw new RangeError('Weights must not be negative');
    offsets[from + 1]!++;
    reverseOffsets[to + 1]!++;
  }
  for (let v = 0; v < n; v++) {
    offsets[v + 1]! += offsets[v]!;
    reverseOffsets[v + 1]! += reverseOffsets[v]!;
  }

  const targets = new Int32Array(m);
  const length = new Float32Array(m);
  const time = new Float32Array(m);
  const sources = new Int32Array(m);
  const edgeIds = new Int32Array(m);
  const next = offsets.slice(0, n);
  const reverseNext = reverseOffsets.slice(0, n);
  let maxSpeed = 0;
  for (const edge of edges) {
    const e = next[edge.from]!++;
    targets[e] = edge.to;
    length[e] = float32NotBelow(edge.length);
    time[e] = float32NotBelow(edge.time ?? edge.length);
    if (time[e]! > 0) maxSpeed = Math.max(maxSpeed, length[e]! / time[e]!);
    const r = reverseNext[edge.to]!++;
    sources[r] = edge.from;
    edgeIds[r] = e;
  }

  return {
    n,
    m,
    lat: Float64Array.from(coordinates.lat),
    lon: Float64Array.from(coordinates.lon),
    offsets,
    targets,
    weights: { length, time },
    maxSpeed,
    reverse: { offsets: reverseOffsets, sources, edge: edgeIds },
    ...(planar && { planar }),
  };
}
