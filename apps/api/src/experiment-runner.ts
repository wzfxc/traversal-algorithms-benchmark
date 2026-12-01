/**
 * The queue of online experiments: the `experiments` table itself, without further services.
 * One experiment runs at a time, in a thread of its own, with the same code as the bench CLI.
 */
import { Worker } from 'node:worker_threads';

import { publicError, type Database } from '@pathfinding/db';

export interface ExperimentWorkerInput {
  id: number;
  databaseUrl: string;
  graphsDir: string;
}

export class ExperimentRunner {
  private worker?: Worker;
  private busy: Promise<void> | undefined;
  /** Something was queued while the runner was looking at the queue. */
  private again = false;
  private closed = false;

  constructor(
    private readonly db: Database,
    private readonly settings: Omit<ExperimentWorkerInput, 'id'>,
    private readonly log: (error: unknown, message: string) => void,
  ) {}

  /** Continue what a previous process of the server left unfinished, then the queue. */
  async start(): Promise<void> {
    try {
      await this.db.experiment.updateMany({
        where: { source: 'web', status: 'running' },
        data: { status: 'queued' },
      });
      this.poke();
    } catch (error) {
      this.log(error, 'the experiment queue is unavailable');
    }
  }

  /** Look for queued experiments, unless that is already happening. */
  poke(): void {
    this.again = true;
    this.busy ??= this.drain()
      .catch((error: unknown) => this.log(error, 'the experiment queue stopped'))
      .finally(() => {
        this.busy = undefined;
      });
  }

  async close(): Promise<void> {
    this.closed = true;
    // The experiment stays `running` and is continued by the next start.
    await this.worker?.terminate();
    await this.busy;
  }

  private async drain(): Promise<void> {
    while (this.again && !this.closed) {
      this.again = false;
      for (;;) {
        const next = await this.db.experiment.findFirst({
          where: { source: 'web', status: 'queued' },
          orderBy: { id: 'asc' },
          select: { id: true },
        });
        if (!next || this.closed) break;
        await this.execute(next.id);
      }
    }
  }

  private async execute(id: number): Promise<void> {
    const failure = await new Promise<Error | undefined>((resolve) => {
      const workerData: ExperimentWorkerInput = { id, ...this.settings };
      const worker = new Worker(new URL('./experiment-worker.ts', import.meta.url), {
        workerData,
        execArgv: ['--import', 'tsx'],
      });
      let error: Error | undefined;
      worker.on('error', (cause: Error) => (error = cause));
      worker.on('exit', (code) =>
        resolve(error ?? (code === 0 ? undefined : new Error(`The worker exited with ${code}`))),
      );
      this.worker = worker;
    });
    this.worker = undefined;
    if (this.closed || !failure) return;

    this.log(failure, `experiment ${id} failed`);
    // A worker that crashed could not record it, and the experiment must not stay queued.
    await this.db.experiment.updateMany({
      where: { id, status: { in: ['queued', 'running'] } },
      data: { status: 'failed', error: publicError(failure) },
    });
  }
}
