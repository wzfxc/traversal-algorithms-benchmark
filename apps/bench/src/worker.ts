/** Measures one graph of an experiment and saves its pairs through its own connection. */
import { parentPort, workerData } from 'node:worker_threads';

import { createDatabase, measurementContext } from '@pathfinding/db';
import { runGraph } from '@pathfinding/experiments';

import type { WorkerInput } from './parallel';

const { config, graphId, experimentId, graphsDir } = workerData as WorkerInput;

const db = createDatabase(process.env.DATABASE_URL!);
try {
  await runGraph(
    config,
    config.plan.graphs.find((g) => g.id === graphId)!,
    {
      ...measurementContext(db, experimentId, config, graphsDir),
      onProgress: (progress) => parentPort!.postMessage(progress),
    },
  );
} finally {
  await db.$disconnect();
}
