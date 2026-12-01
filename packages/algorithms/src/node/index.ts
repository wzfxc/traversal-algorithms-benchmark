/** The cache of preprocessed landmarks in `<graphs>/landmarks/`; for Node.js only. */
import { mkdir, open, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import type { Graph } from '@pathfinding/graph';
import type { LandmarkStrategy, Metric } from '@pathfinding/shared';

import {
  DEFAULT_LANDMARK_SEED,
  DEFAULT_LANDMARK_STRATEGY,
  preprocessLandmarks,
} from '../landmarks';
import { encodeLandmarks, parseLandmarks, type LandmarkFile } from '../landmarks-format';

export interface LandmarkRequest {
  graphsDir: string;
  graphId: string;
  /** SHA-256 of the graph file: landmarks of a rebuilt graph are not used. */
  graphSha256: string;
  metric: Metric;
  count: number;
  strategy?: LandmarkStrategy;
  seed?: number;
}

export interface StoredLandmarks extends LandmarkFile {
  /** The shared memory behind the arrays, for worker threads. */
  buffer: SharedArrayBuffer;
}

export function landmarkPath({
  graphsDir,
  graphId,
  metric,
  count,
  strategy = DEFAULT_LANDMARK_STRATEGY,
  seed = DEFAULT_LANDMARK_SEED,
}: LandmarkRequest): string {
  return join(graphsDir, 'landmarks', `${graphId}.${metric}.${count}.${strategy}.${seed}.alt`);
}

/** The cached file, unless it is missing, damaged or of another graph file. */
export async function readLandmarks(
  request: LandmarkRequest,
): Promise<StoredLandmarks | undefined> {
  try {
    const file = await open(landmarkPath(request), 'r');
    try {
      const { size } = await file.stat();
      const buffer = new SharedArrayBuffer(size);
      const bytes = new Uint8Array(buffer);
      for (let done = 0; done < size;) {
        const { bytesRead } = await file.read(bytes, done, size - done, done);
        if (bytesRead === 0) return undefined;
        done += bytesRead;
      }
      const parsed = parseLandmarks(buffer);
      return parsed.graphSha256 === request.graphSha256 ? { ...parsed, buffer } : undefined;
    } finally {
      await file.close();
    }
  } catch {
    return undefined; // the caller builds it anew
  }
}

/** Compute the landmarks, time it and write the cache file. */
export async function buildLandmarks(
  graph: Graph,
  request: LandmarkRequest,
): Promise<StoredLandmarks & { bytes: number }> {
  const {
    metric,
    count,
    strategy = DEFAULT_LANDMARK_STRATEGY,
    seed = DEFAULT_LANDMARK_SEED,
  } = request;
  const started = process.hrtime.bigint();
  const landmarks = preprocessLandmarks(graph, { metric, count, strategy, seed });
  const preprocessingMs = Number(process.hrtime.bigint() - started) / 1e6;

  const encoded = new Uint8Array(
    encodeLandmarks({
      landmarks,
      n: graph.n,
      strategy,
      seed,
      preprocessingMs,
      graphSha256: request.graphSha256,
    }),
  );
  const path = landmarkPath(request);
  await mkdir(dirname(path), { recursive: true });
  // Renamed into place, so that a reader never sees a half-written file.
  const temporary = `${path}.${process.pid}.tmp`;
  await writeFile(temporary, encoded);
  await rename(temporary, path);

  const buffer = new SharedArrayBuffer(encoded.byteLength);
  new Uint8Array(buffer).set(encoded);
  return { ...parseLandmarks(buffer), buffer, bytes: encoded.byteLength };
}
