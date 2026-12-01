/**
 * Reader of the binary graph format (docs/SPEC.md, section 6).
 * `data-pipeline/export_format.py` writes it: change both together.
 */
import type { Graph } from './graph';

const MAGIC = 'PFG1';
const VERSION = 1;
const HEADER_SIZE = 64;
const FLAG_REVERSE = 1;
const FLAG_GEOMETRY = 2;

export class GraphFormatError extends Error {
  override name = 'GraphFormatError';
}

type TypedArrayConstructor<T> = {
  new (buffer: ArrayBufferLike, byteOffset: number, length: number): T;
  readonly BYTES_PER_ELEMENT: number;
};

/**
 * Create a graph whose arrays are views into `data`, without copying.
 * The only exception: input that does not start on an 8-byte boundary is copied once.
 */
export function parseGraph(
  data: ArrayBufferLike | Uint8Array,
  /** Pass a known maximum speed to skip the pass over all edges that computes it. */
  known: { maxSpeed?: number } = {},
): Graph {
  let bytes = ArrayBuffer.isView(data) ? data : new Uint8Array(data);
  if (bytes.byteOffset % 8 !== 0) bytes = new Uint8Array(bytes);
  // Typed arrays use the byte order of the machine, the file is little-endian.
  if (new Uint8Array(new Uint16Array([1]).buffer)[0] !== 1) {
    throw new GraphFormatError('Big-endian machines are not supported');
  }

  if (bytes.byteLength < HEADER_SIZE || String.fromCharCode(...bytes.subarray(0, 4)) !== MAGIC) {
    throw new GraphFormatError(`Not a graph file: the "${MAGIC}" header is missing`);
  }
  const header = new DataView(bytes.buffer, bytes.byteOffset, HEADER_SIZE);
  const version = header.getUint32(4, true);
  if (version !== VERSION) {
    throw new GraphFormatError(`Unsupported graph format version ${version}, expected ${VERSION}`);
  }
  const n = header.getUint32(8, true);
  const m = header.getUint32(12, true);
  const flags = header.getUint32(16, true);

  // Sections are addressed by their position in the header's offset table.
  const section = <T>(index: number, type: TypedArrayConstructor<T>, length: number): T => {
    const offset = header.getUint32(20 + 4 * index, true);
    const end = offset + length * type.BYTES_PER_ELEMENT;
    if (offset < HEADER_SIZE || offset % 8 !== 0 || end > bytes.byteLength) {
      throw new GraphFormatError(`Corrupted graph file: section ${index} is out of bounds`);
    }
    return new type(bytes.buffer, bytes.byteOffset + offset, length);
  };

  const length = section(4, Float32Array, m);
  const time = section(5, Float32Array, m);
  const graph: Graph = {
    n,
    m,
    lat: section(0, Float64Array, n),
    lon: section(1, Float64Array, n),
    offsets: section(2, Int32Array, n + 1),
    targets: section(3, Int32Array, m),
    weights: { length, time },
    maxSpeed: known.maxSpeed ?? maxSpeedOf(length, time),
  };
  if (graph.offsets[0] !== 0 || graph.offsets[n] !== m) {
    throw new GraphFormatError('Corrupted graph file: edge offsets do not match the edge count');
  }
  if (flags & FLAG_REVERSE) {
    graph.reverse = {
      offsets: section(6, Int32Array, n + 1),
      sources: section(7, Int32Array, m),
      edge: section(8, Int32Array, m),
    };
  }
  if (flags & FLAG_GEOMETRY) {
    const offsets = section(9, Int32Array, m + 1);
    graph.geometry = { offsets, coords: section(10, Float32Array, 2 * offsets[m]!) };
  }
  return graph;
}

function maxSpeedOf(length: Float32Array, time: Float32Array): number {
  let max = 0;
  for (let e = 0; e < length.length; e++) {
    if (time[e]! > 0) max = Math.max(max, length[e]! / time[e]!);
  }
  return max;
}
