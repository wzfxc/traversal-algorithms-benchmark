/** The code of an isolate: a worker thread or a forked process that measures one variant. */
import { readFile } from 'node:fs/promises';
import { parentPort } from 'node:worker_threads';

import { ALGORITHMS, parseLandmarks } from '@pathfinding/algorithms';
import { parseGraph } from '@pathfinding/graph';
import { loadGraph } from '@pathfinding/graph/node';

import { garbageCollector } from './environment';
import { buildGridGraph } from './grids';
import type { IsolateInit, Reply, Request, Source } from './isolate';
import { localMeasurer, type Measurer } from './measure';

async function bytes({ path, buffer }: Source): Promise<ArrayBufferLike> {
  if (buffer) return buffer;
  // A copy: a small file can share its ArrayBuffer with other data of Node.
  return new Uint8Array(await readFile(path)).buffer;
}

async function create({ algorithm, options, repeats, graph, landmarks }: IsolateInit) {
  const loaded =
    graph.type === 'grid'
      ? buildGridGraph(graph.id)
      : graph.buffer
        ? parseGraph(graph.buffer)
        : await loadGraph(graph.path);
  return localMeasurer({
    graph: loaded,
    search: ALGORITHMS[algorithm].search,
    options: {
      ...options,
      landmarks: landmarks && parseLandmarks(await bytes(landmarks)).landmarks,
    },
    repeats,
    collect: garbageCollector(),
  });
}

let measurer: Measurer | undefined;

async function handle(request: Request): Promise<Reply> {
  try {
    if (request.type === 'init') measurer = await create(request.init);
    else if (request.type === 'warmUp') await measurer!.warmUp(request.pairs);
    else if (request.type === 'collect') await measurer!.collect();
    else return { ok: true, measurement: await measurer!.measure(request.ends) };
    return { ok: true };
  } catch (error) {
    const { name, message } = error instanceof Error ? error : new Error(String(error));
    return { ok: false, name, message };
  }
}

if (parentPort) {
  const port = parentPort;
  port.on('message', (request: Request) => void handle(request).then((r) => port.postMessage(r)));
} else {
  process.on('message', (request) => void handle(request as Request).then((r) => process.send!(r)));
}
