/** What `runGraph` needs to measure a stored experiment, from files and the database. */
import { join } from 'node:path';

import { landmarkPath, type LandmarkRequest } from '@pathfinding/algorithms/node';
import {
  buildGridGraph,
  garbageCollector,
  isolatedMeasurer,
  performanceCores,
  type IsolateInit,
  type RunContext,
} from '@pathfinding/experiments';
import { loadSharedGraph } from '@pathfinding/graph/node';
import { isGridId, type StoredConfig } from '@pathfinding/shared';

import type { Database } from './client';
import { pairStore, readPairs } from './experiments';
import { landmarksFor } from './landmarks';

/** The processors the measuring processes of this configuration are restricted to. */
export function affinityFor(config: StoredConfig): Promise<string | null> {
  return config.pinPerformanceCores && config.isolation === 'process'
    ? performanceCores()
    : Promise.resolve(null);
}

export function measurementContext(
  db: Database,
  experimentId: number,
  config: StoredConfig,
  graphsDir: string,
): Omit<RunContext, 'onProgress'> {
  const graphPath = (graphId: string) => join(graphsDir, `${graphId}.bin`);
  const request = (
    graphId: string,
    options: Pick<LandmarkRequest, 'metric' | 'count' | 'strategy'>,
  ): LandmarkRequest => {
    const { fileSha256 } = config.plan.graphs.find((g) => g.id === graphId)!;
    return { graphsDir, graphId, graphSha256: fileSha256, ...options };
  };

  return {
    store: pairStore(db, experimentId),
    // In shared memory, so that the threads of the algorithms need no copies.
    loadGraph: async (graphId) =>
      isGridId(graphId)
        ? buildGridGraph(graphId)
        : (await loadSharedGraph(graphPath(graphId))).graph,
    sharedPairs: (graphId) => readPairs(db, config.plan.pairsExperimentId!, graphId),
    loadLandmarks: async (graphId, graph, options) =>
      (await landmarksFor(db, graph, request(graphId, options))).landmarks,
    createMeasurer: async ({ graphId, graph, variant, options: { landmarks, ...options } }) => {
      const affinity = await affinityFor(config);
      const init: IsolateInit = {
        algorithm: variant.algorithm,
        options,
        repeats: config.repeats,
        graph: isGridId(graphId)
          ? { type: 'grid', id: graphId }
          : {
              type: 'file',
              path: graphPath(graphId),
              buffer: graph.offsets.buffer as SharedArrayBuffer,
            },
        // Only the isolate of ALT gets the landmarks into its memory.
        landmarks: landmarks && {
          path: landmarkPath(
            request(graphId, {
              metric: landmarks.metric,
              count: variant.landmarks!,
              strategy: config.landmarkStrategy,
            }),
          ),
          buffer: landmarks.from.buffer as SharedArrayBuffer,
        },
      };
      return isolatedMeasurer(config.isolation, init, affinity);
    },
    collect: garbageCollector(),
  };
}
