/**
 * Binary formats between the API and the frontend, all little-endian.
 *
 * Envelope (a response with traces): "PFE1", u32 JSON byte length, the JSON, zero padding to a
 * multiple of 4, then the Int32 data of all traces.
 *
 * Network (a graph for drawing): "PFN1", u32 vertex count, u32 path count, u32 point count,
 * Float32 [lon, lat] per vertex, and if there are paths, Uint32 start index per path plus one,
 * then Float32 [lon, lat] per point.
 */

// Available in browsers and Node alike; declared here to keep both out of the type settings.
declare const TextEncoder: { new (): { encode(text: string): Uint8Array } };
declare const TextDecoder: { new (): { decode(bytes: Uint8Array): string } };

const ENVELOPE = 0x31454650; // "PFE1"
const NETWORK = 0x314e4650; // "PFN1"

const align = (bytes: number) => (bytes + 3) & ~3;

export function encodeEnvelope(body: unknown, arrays: readonly Int32Array[]): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify(body));
  const start = align(8 + json.length);
  const count = arrays.reduce((sum, a) => sum + a.length, 0);
  const bytes = new Uint8Array(start + 4 * count);
  new Uint32Array(bytes.buffer, 0, 2).set([ENVELOPE, json.length]);
  bytes.set(json, 8);
  const data = new Int32Array(bytes.buffer, start, count);
  let at = 0;
  for (const array of arrays) {
    data.set(array, at);
    at += array.length;
  }
  return bytes;
}

/** Copy into a buffer of its own if needed, so that typed array views are aligned. */
const aligned = (bytes: Uint8Array) => (bytes.byteOffset % 4 === 0 ? bytes : new Uint8Array(bytes));

export function decodeEnvelope<T>(input: Uint8Array): { body: T; data: Int32Array } {
  const bytes = aligned(input);
  const [magic, length] = new Uint32Array(bytes.buffer, bytes.byteOffset, 2);
  if (magic !== ENVELOPE) throw new Error('Not a trace envelope');
  const start = align(8 + length!);
  return {
    body: JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + length!))) as T,
    data: new Int32Array(bytes.buffer, bytes.byteOffset + start, (bytes.byteLength - start) / 4),
  };
}

export interface Network {
  /** lon, lat of every vertex. */
  vertices: Float32Array;
  /** Road polylines: path `i` has points `starts[i] .. starts[i + 1] - 1`. */
  lines?: { starts: Uint32Array; points: Float32Array };
}

export function encodeNetwork({ vertices, lines }: Network): Uint8Array {
  const n = vertices.length / 2;
  const paths = lines ? lines.starts.length - 1 : 0;
  const points = lines ? lines.points.length / 2 : 0;
  const words = 4 + 2 * n + (lines ? paths + 1 + 2 * points : 0);
  const bytes = new Uint8Array(4 * words);
  new Uint32Array(bytes.buffer, 0, 4).set([NETWORK, n, paths, points]);
  new Float32Array(bytes.buffer, 16, 2 * n).set(vertices);
  if (lines) {
    const at = 16 + 8 * n;
    new Uint32Array(bytes.buffer, at, paths + 1).set(lines.starts);
    new Float32Array(bytes.buffer, at + 4 * (paths + 1), 2 * points).set(lines.points);
  }
  return bytes;
}

export function decodeNetwork(input: Uint8Array): Network {
  const bytes = aligned(input);
  const { buffer, byteOffset } = bytes;
  const [magic, n, paths, points] = new Uint32Array(buffer, byteOffset, 4);
  if (magic !== NETWORK) throw new Error('Not a network file');
  const network: Network = { vertices: new Float32Array(buffer, byteOffset + 16, 2 * n!) };
  const at = byteOffset + 16 + 8 * n!;
  if (bytes.byteLength > at - byteOffset) {
    network.lines = {
      starts: new Uint32Array(buffer, at, paths! + 1),
      points: new Float32Array(buffer, at + 4 * (paths! + 1), 2 * points!),
    };
  }
  return network;
}

/** Cells as bits, least significant first: the wire format of grid walls. */
export function packBits(cells: ArrayLike<number>): Uint8Array {
  const bytes = new Uint8Array(Math.ceil(cells.length / 8));
  for (let i = 0; i < cells.length; i++) {
    if (cells[i]) bytes[i >> 3]! |= 1 << (i & 7);
  }
  return bytes;
}

export function unpackBits(bytes: Uint8Array, count: number): Uint8Array {
  if (bytes.length !== Math.ceil(count / 8)) {
    throw new RangeError(`Expected ${Math.ceil(count / 8)} bytes for ${count} cells`);
  }
  return Uint8Array.from({ length: count }, (_, i) => (bytes[i >> 3]! >> (i & 7)) & 1);
}
