/** Runs one online experiment outside the event loop, with a database connection of its own. */
import { workerData } from 'node:worker_threads';

import { createDatabase, executeExperiment, publicError } from '@pathfinding/db';

import type { ExperimentWorkerInput } from './experiment-runner';

const { id, databaseUrl, graphsDir } = workerData as ExperimentWorkerInput;

const db = createDatabase(databaseUrl);
try {
  await executeExperiment(db, id, { graphsDir });
} catch (error) {
  // Also for failures before the experiment started, which it has not recorded itself.
  await db.experiment.update({
    where: { id },
    data: { status: 'failed', error: publicError(error) },
  });
  throw error; // the runner logs it in full
} finally {
  await db.$disconnect();
}
