/** File access for Node.js; kept apart so that the main entry stays browser-safe. */
import { open, readFile } from 'node:fs/promises';

import { parseGraph } from '../format';
import type { Graph } from '../graph';

export { readGraphMetas, type GraphMeta, type GraphMetaFiles } from './meta';

export async function loadGraph(path: string): Promise<Graph> {
  return parseGraph(await readFile(path));
}

/** Load into shared memory, so that worker threads can use the arrays without copying them. */
export async function loadSharedGraph(
  path: string,
): Promise<{ graph: Graph; buffer: SharedArrayBuffer }> {
  const file = await open(path, 'r');
  try {
    const { size } = await file.stat();
    const buffer = new SharedArrayBuffer(size);
    const bytes = new Uint8Array(buffer);
    for (let done = 0; done < size;) {
      const { bytesRead } = await file.read(bytes, done, size - done, done);
      if (bytesRead === 0) throw new Error(`${path} ended early`);
      done += bytesRead;
    }
    return { graph: parseGraph(buffer), buffer };
  } finally {
    await file.close();
  }
}
