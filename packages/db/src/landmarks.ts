/** Landmarks for experiments and `bench preprocess`: cached on disk, their cost in the database. */
import {
  buildLandmarks,
  readLandmarks,
  type LandmarkRequest,
  type StoredLandmarks,
} from '@pathfinding/algorithms/node';
import type { Graph } from '@pathfinding/graph';
import type { Environment } from '@pathfinding/shared';

import type { Database } from './client';

/**
 * From the cache, or computed and then recorded in the `preprocessing` table. `rebuild` computes
 * even if cached, to measure the preprocessing again.
 */
export async function landmarksFor(
  db: Database,
  graph: Graph,
  request: LandmarkRequest,
  {
    rebuild = false,
    power,
    warmup = false,
  }: { rebuild?: boolean; power?: Environment['power']; warmup?: boolean } = {},
): Promise<StoredLandmarks> {
  const cached = rebuild ? undefined : await readLandmarks(request);
  if (cached) return cached;
  const built = await buildLandmarks(graph, request);
  await db.preprocessing.create({
    data: {
      graphId: request.graphId,
      algorithm: 'alt',
      params: {
        metric: request.metric,
        landmarks: built.landmarks.ids.length,
        strategy: built.strategy,
        seed: built.seed,
        // Rows without `power` were measured before it was recorded, in the efficiency mode.
        ...(power && { power: { ...power } }),
        ...(warmup && { warmup: true }),
      },
      timeMs: built.preprocessingMs,
      bytes: BigInt(built.bytes),
    },
  });
  return built;
}
