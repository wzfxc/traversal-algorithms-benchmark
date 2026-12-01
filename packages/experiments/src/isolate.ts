/**
 * A variant measured in an isolate of its own: a worker thread, or a process. Each has its own
 * JIT feedback and heap, so that the other algorithms of an experiment do not change how it is
 * compiled or when it pauses for garbage (docs/measurements/isolation.md). The graph is shared
 * by threads; the CPU and its caches by everything.
 *
 * The caller waits for each answer, so only one isolate works at a time.
 */
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';

import type { AlgorithmId, Isolation, SearchOptions } from '@pathfinding/shared';

import { setAffinity } from './affinity';
import type { Measurement, Measurer, QueryEnds } from './measure';

/** Bytes shared with a thread, or the file a process reads itself. */
export interface Source {
  path: string;
  buffer?: SharedArrayBuffer;
}

export interface IsolateInit {
  algorithm: AlgorithmId;
  /** Without `landmarks`: those are loaded in the isolate. */
  options: SearchOptions;
  repeats: number;
  graph: ({ type: 'file' } & Source) | { type: 'grid'; id: string };
  landmarks?: Source;
}

export type Request =
  | { type: 'init'; init: IsolateInit }
  | { type: 'warmUp'; pairs: readonly QueryEnds[] }
  | { type: 'measure'; ends: QueryEnds }
  | { type: 'collect' };

export type Reply =
  { ok: true; measurement?: Measurement } | { ok: false; name: string; message: string };

interface Channel {
  send(request: Request): void;
  onReply(listener: (reply: Reply) => void): void;
  onDeath(listener: (reason: string) => void): void;
  close(): Promise<void>;
}

const ENTRY = new URL('./isolate-entry.ts', import.meta.url);
/** The isolates load TypeScript the same way their parent does. */
const EXEC_ARGV = ['--import', 'tsx'];

function threadChannel(): Channel {
  const worker = new Worker(ENTRY, { execArgv: EXEC_ARGV });
  let closing = false;
  return {
    send: (request) => worker.postMessage(request),
    onReply: (listener) => worker.on('message', listener),
    onDeath(listener) {
      worker.on('error', (error: Error) => listener(error.message));
      worker.on('exit', (code) => closing || listener(`exited with ${code}`));
    },
    async close() {
      closing = true;
      await worker.terminate();
    },
  };
}

function processChannel(): Channel & { pid: number } {
  const child = fork(fileURLToPath(ENTRY), [], {
    execArgv: EXEC_ARGV,
    // JSON would turn the Infinity of a missing path into null.
    serialization: 'advanced',
  });
  let closing = false;
  return {
    pid: child.pid!,
    send: (request) => void child.send(request),
    onReply: (listener) => child.on('message', (reply) => listener(reply as Reply)),
    onDeath(listener) {
      child.on('error', (error) => listener(error.message));
      child.on('exit', (code) => closing || listener(`exited with ${code}`));
    },
    async close() {
      closing = true;
      if (child.exitCode !== null) return;
      const gone = new Promise((resolve) => child.once('exit', resolve));
      child.kill();
      await gone;
    },
  };
}

export async function isolatedMeasurer(
  mode: Isolation,
  init: IsolateInit,
  /** The processors a process is restricted to; not applied to threads. */
  affinity?: string | null,
): Promise<Measurer> {
  const child = mode === 'process' ? processChannel() : undefined;
  const channel = child ?? threadChannel();
  let pending: { resolve(reply: Reply): void; reject(error: Error): void } | undefined;
  let dead: Error | undefined;
  channel.onReply((reply) => pending?.resolve(reply));
  channel.onDeath((reason) => {
    dead = new Error(`The isolate of ${init.algorithm} died: ${reason}`);
    pending?.reject(dead);
  });

  const call = async (request: Request): Promise<Measurement | undefined> => {
    if (dead) throw dead;
    const reply = await new Promise<Reply>((resolve, reject) => {
      pending = { resolve, reject };
      channel.send(request);
    });
    pending = undefined;
    if (reply.ok) return reply.measurement;
    throw Object.assign(new Error(reply.message), { name: reply.name });
  };

  // A thread shares the bytes; a process must not be sent them.
  const shared = <T extends Source>(source: T): T =>
    mode === 'thread' ? source : { ...source, buffer: undefined };
  try {
    // Before the graph is loaded and anything is compiled.
    if (child && affinity) await setAffinity(child.pid, affinity);
    await call({
      type: 'init',
      init: {
        ...init,
        graph: init.graph.type === 'file' ? shared(init.graph) : init.graph,
        landmarks: init.landmarks && shared(init.landmarks),
      },
    });
  } catch (error) {
    await channel.close();
    throw error;
  }

  return {
    warmUp: async (pairs) => void (await call({ type: 'warmUp', pairs })),
    measure: async (ends) => (await call({ type: 'measure', ends }))!,
    collect: async () => void (await call({ type: 'collect' })),
    close: () => channel.close(),
  };
}
