/** Runs one online experiment outside the event loop, with a database connection of its own. */
import { workerData } from 'node:worker_threads';

import { createDatabase, executeExperiment } from '@pathfinding/db';

import type { ExperimentWorkerInput } from './experiment-runner';

const { id, databaseUrl, graphsDir } = workerData as ExperimentWorkerInput;

const db = createDatabase(databaseUrl);
try {
  await executeExperiment(db, id, { graphsDir });
} finally {
  await db.$disconnect();
}
