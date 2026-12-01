/**
 * Landmarks as one block of bytes: for the cache on disk and for sharing between threads.
 *
 * Little-endian, 128-byte header: magic `PFL1`, version, n, k, metric, strategy, seed (u32
 * each), preprocessing time in ms (f64 at 32), SHA-256 of the graph file as 64 ASCII characters
 * (at 40). Then the k landmark ids (padded to 8 bytes), `from` and `to` (n * k doubles each).
 */
import {
  LANDMARK_STRATEGIES,
  type LandmarkStrategy,
  type Landmarks,
  type Metric,
} from '@pathfinding/shared';

const MAGIC = 0x314c4650; // "PFL1"
const VERSION = 1;
const HEADER = 128;
const METRICS = ['length', 'time'] as const satisfies readonly Metric[];

export interface LandmarkFile {
  landmarks: Landmarks;
  n: number;
  strategy: LandmarkStrategy;
  seed: number;
  preprocessingMs: number;
  graphSha256: string;
}

const idsBytes = (k: number) => 8 * Math.ceil(k / 2);

export function encodeLandmarks(file: LandmarkFile): ArrayBuffer {
  const { landmarks, n, strategy, seed, preprocessingMs, graphSha256 } = file;
  const k = landmarks.ids.length;
  const buffer = new ArrayBuffer(HEADER + idsBytes(k) + 16 * n * k);
  const view = new DataView(buffer);
  [
    MAGIC,
    VERSION,
    n,
    k,
    METRICS.indexOf(landmarks.metric),
    LANDMARK_STRATEGIES.indexOf(strategy),
    seed,
  ].forEach((value, i) => view.setUint32(4 * i, value, true));
  view.setFloat64(32, preprocessingMs, true);
  for (let i = 0; i < 64; i++) view.setUint8(40 + i, graphSha256.charCodeAt(i) || 0);
  new Int32Array(buffer, HEADER, k).set(landmarks.ids);
  new Float64Array(buffer, HEADER + idsBytes(k), n * k).set(landmarks.from);
  new Float64Array(buffer, HEADER + idsBytes(k) + 8 * n * k, n * k).set(landmarks.to);
  return buffer;
}

/** Views over `buffer`, without copying. */
export function parseLandmarks(buffer: ArrayBufferLike): LandmarkFile {
  const view = new DataView(buffer);
  const u32 = (i: number) => view.getUint32(4 * i, true);
  if (buffer.byteLength < HEADER || u32(0) !== MAGIC || u32(1) !== VERSION) {
    throw new Error('Not a landmark file of this version');
  }
  const n = u32(2);
  const k = u32(3);
  const metric = METRICS[u32(4)];
  const strategy = LANDMARK_STRATEGIES[u32(5)];
  if (!metric || !strategy || buffer.byteLength !== HEADER + idsBytes(k) + 16 * n * k) {
    throw new Error('A damaged landmark file');
  }
  let graphSha256 = '';
  for (let i = 0; i < 64; i++) {
    const code = view.getUint8(40 + i);
    if (code) graphSha256 += String.fromCharCode(code);
  }
  return {
    n,
    strategy,
    seed: u32(6),
    preprocessingMs: view.getFloat64(32, true),
    graphSha256,
    landmarks: {
      metric,
      ids: new Int32Array(buffer, HEADER, k),
      from: new Float64Array(buffer, HEADER + idsBytes(k), n * k),
      to: new Float64Array(buffer, HEADER + idsBytes(k) + 8 * n * k, n * k),
    },
  };
}
