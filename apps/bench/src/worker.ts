/** Measures one graph of an experiment and saves its pairs through its own connection. */
import { join } from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';

import { createDatabase, landmarksFor, pairStore, readPairs } from '@pathfinding/db';
import { garbageCollector, runGraph } from '@pathfinding/experiments';
import { loadGraph } from '@pathfinding/graph/node';

import type { WorkerInput } from './parallel';

const { config, graphId, experimentId, graphsDir } = workerData as WorkerInput;

const db = createDatabase(process.env.DATABASE_URL!);
try {
  await runGraph(
    config,
    config.plan.graphs.find((g) => g.id === graphId)!,
    {
      store: pairStore(db, experimentId),
      loadGraph: (id) => loadGraph(join(graphsDir, `${id}.bin`)),
      sharedPairs: (id) => readPairs(db, config.plan.pairsExperimentId!, id),
      loadLandmarks: async (id, graph, options) => {
        const { fileSha256 } = config.plan.graphs.find((g) => g.id === id)!;
        const request = { graphsDir, graphId: id, graphSha256: fileSha256, ...options };
        return (await landmarksFor(db, graph, request)).landmarks;
      },
      collect: garbageCollector(),
      onProgress: (progress) => parentPort!.postMessage(progress),
    },
  );
} finally {
  await db.$disconnect();
}
