/** Run a stored experiment: used by the bench CLI and by the queue of the API. */
import { join } from 'node:path';

import {
  collectEnvironment,
  ConfigError,
  garbageCollector,
  OptimalityError,
  powerState,
  runExperiment,
  type Progress,
} from '@pathfinding/experiments';
import { loadGraph, readGraphMetas } from '@pathfinding/graph/node';
import { storedConfigSchema, type Environment, type StoredConfig } from '@pathfinding/shared';

import { syncGraphs, type Database } from './client';
import { REPO_ROOT } from './env';
import { pairStore, readPairs, sessionsOf } from './experiments';
import { landmarksFor } from './landmarks';
import { powerDiffers } from './power';

export interface ExecuteOptions {
  graphsDir: string;
  onProgress?(progress: Progress): void;
  /** Warnings about the conditions of the measurement. */
  warn?(message: string): void;
  /** Recorded in the environment. */
  workers?: number;
  /** Measure in another way, e.g. in worker threads; by default in this thread. */
  measure?(config: StoredConfig): Promise<void>;
}

/**
 * What may be stored and shown through the API: the messages written for the user. Others can
 * carry paths or connection details and belong in the log only.
 */
export const publicError = (error: unknown): string =>
  error instanceof ConfigError || error instanceof OptimalityError
    ? error.message
    : 'Internal error: see the log of the process that ran the experiment';

export async function executeExperiment(
  db: Database,
  id: number,
  { graphsDir, onProgress, warn = () => {}, workers = 1, measure }: ExecuteOptions,
): Promise<void> {
  const row = await db.experiment.findUniqueOrThrow({ where: { id } });
  const config = storedConfigSchema.parse(row.config);

  const { graphs } = await readGraphMetas(graphsDir);
  const used = config.plan.graphs.map((planned) => {
    const meta = graphs.find((g) => g.id === planned.id);
    if (!meta || meta.file_sha256 !== planned.fileSha256) {
      throw new ConfigError(
        `Graph "${planned.id}" is missing or was rebuilt: this experiment cannot continue`,
      );
    }
    return meta;
  });

  const environment = await collectEnvironment(REPO_ROOT, workers);
  const { source } = environment.power;
  if (config.requireAcPower && source !== 'ac') {
    throw new ConfigError(`The experiment requires mains power, the power source is: ${source}`);
  }
  if (source === 'battery') warn('Running on battery: these timings are not final.');
  const sessions = sessionsOf(row);
  const previous = sessions.at(-1);
  if (previous && previous.gitCommit !== environment.gitCommit) {
    warn('The code changed since the previous session of this experiment.');
  }

  /** Record the power state at the end of this session, whichever way it ended. */
  const finish = async () => {
    const ended: Environment = { ...environment, powerAtEnd: await powerState() };
    const all = [...sessions, ended];
    const powerChanged = powerDiffers(all);
    if (powerChanged) warn('The power source or plan changed: these timings are suspect.');
    return { environment: { sessions: all }, powerChanged };
  };

  await syncGraphs(db, used);
  await db.experiment.update({
    where: { id },
    data: {
      status: 'running',
      error: null,
      finishedAt: null,
      environment: { sessions: [...sessions, environment] },
    },
  });

  try {
    if (measure) {
      await measure(config);
    } else {
      await runExperiment(config, {
        store: pairStore(db, id),
        loadGraph: (graphId) => loadGraph(join(graphsDir, `${graphId}.bin`)),
        sharedPairs: (graphId) => readPairs(db, config.plan.pairsExperimentId!, graphId),
        loadLandmarks: async (graphId, graph, options) => {
          const { fileSha256 } = config.plan.graphs.find((g) => g.id === graphId)!;
          const request = { graphsDir, graphId, graphSha256: fileSha256, ...options };
          return (await landmarksFor(db, graph, request)).landmarks;
        },
        collect: garbageCollector(),
        onProgress,
      });
    }
  } catch (error) {
    await db.experiment.update({
      where: { id },
      data: { status: 'failed', error: publicError(error), ...(await finish()) },
    });
    throw error;
  }
  await db.experiment.update({
    where: { id },
    data: { status: 'done', finishedAt: new Date(), ...(await finish()) },
  });
}
