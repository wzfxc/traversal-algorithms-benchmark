/** A pool of search workers, so that a long search does not block the server. */
import { Piscina } from 'piscina';

import { HttpError } from './errors';
import type { PreprocessTask, RunOutput, SearchTask } from './tasks';

export class RouteService {
  private readonly pool: Piscina<SearchTask, RunOutput[]>;
  private readonly limit: number;
  /** Searches running or waiting. */
  private active = 0;

  constructor(
    workers: number,
    private readonly timeoutMs: number,
  ) {
    // Beyond this it is better to answer "busy" at once than to let requests time out.
    // Counted here: the queue limit of the pool does not apply to tasks that can be aborted.
    this.limit = 33 * workers;
    this.pool = new Piscina({
      filename: new URL('./worker.ts', import.meta.url).href,
      // The workers load TypeScript the same way the server does.
      execArgv: ['--import', 'tsx'],
      minThreads: workers,
      maxThreads: workers,
    });
  }

  /** The time limit covers waiting for a free worker as well as the search. */
  async run(task: SearchTask): Promise<RunOutput[]> {
    if (this.active >= this.limit) {
      throw new HttpError(503, 'server_busy', 'Too many searches are waiting');
    }
    this.active++;
    const signal = AbortSignal.timeout(this.timeoutMs);
    try {
      // Aborting a running task stops its worker; the pool starts a new one.
      return await this.pool.run(task, { signal });
    } catch (error) {
      if (signal.aborted) {
        throw new HttpError(503, 'search_timeout', `The search took over ${this.timeoutMs} ms`);
      }
      if (error instanceof Error && error.name === 'RangeError') {
        throw new HttpError(400, 'invalid_request', error.message);
      }
      throw error;
    } finally {
      this.active--;
    }
  }

  /** No time limit: on the whole country this takes far longer than a search. */
  async preprocess(task: PreprocessTask): Promise<void> {
    await (this.pool as unknown as Piscina<PreprocessTask, void>).run(task);
  }

  get workers(): number {
    return this.pool.threads.length;
  }

  close(): Promise<void> {
    return this.pool.destroy();
  }
}
