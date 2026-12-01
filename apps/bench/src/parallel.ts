/**
 * Several graphs measured at the same time, one per worker thread. Cores then compete for
 * memory and cache, so this serves quick looks; final timings use one worker.
 */
import { Worker } from 'node:worker_threads';

import type { Progress } from '@pathfinding/experiments';
import type { StoredConfig } from '@pathfinding/shared';

export interface WorkerInput {
  config: StoredConfig;
  graphId: string;
  experimentId: number;
  graphsDir: string;
}

export async function measureInWorkers(
  config: StoredConfig,
  {
    id,
    workers,
    graphsDir,
    onProgress,
  }: { id: number; workers: number; graphsDir: string; onProgress(progress: Progress): void },
): Promise<void> {
  const queue = config.plan.graphs.map((g) => g.id);
  const running = new Set<Worker>();

  const measure = (graphId: string) =>
    new Promise<void>((resolve, reject) => {
      const workerData: WorkerInput = { config, graphId, experimentId: id, graphsDir };
      const worker = new Worker(new URL('./worker.ts', import.meta.url), {
        workerData,
        execArgv: ['--import', 'tsx'],
      });
      running.add(worker);
      worker.on('message', onProgress);
      worker.on('error', reject);
      worker.on('exit', (code) => {
        running.delete(worker);
        if (code === 0) resolve();
        else reject(new Error(`The worker of ${graphId} stopped with code ${code}`));
      });
    });

  const lane = async () => {
    for (let graphId = queue.shift(); graphId; graphId = queue.shift()) await measure(graphId);
  };
  try {
    await Promise.all(Array.from({ length: workers }, lane));
  } catch (error) {
    // One failure stops the whole run: the others must not go on writing.
    queue.length = 0;
    await Promise.all([...running].map((worker) => worker.terminate()));
    throw error;
  }
}
