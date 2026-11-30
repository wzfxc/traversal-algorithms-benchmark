/** File access for Node.js; kept apart so that the main entry stays browser-safe. */
import { readFile } from 'node:fs/promises';

import { parseGraph } from '../format';
import type { Graph } from '../graph';

export async function loadGraph(path: string): Promise<Graph> {
  return parseGraph(await readFile(path));
}
