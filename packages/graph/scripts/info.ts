/** Print the size and load time of a graph: `pnpm graph:info kyiv`. */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadGraph } from '../src/node';

const id = process.argv[2];
if (!id) {
  console.error('Usage: pnpm graph:info <graph id>');
  process.exit(1);
}

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
const path = resolve(repoRoot, process.env.GRAPHS_DIR ?? 'data/graphs', `${id}.bin`);

const started = process.hrtime.bigint();
const graph = await loadGraph(path);
const loadMs = Number(process.hrtime.bigint() - started) / 1e6;

console.log(`${id}: N = ${graph.n}, M = ${graph.m}, loaded in ${loadMs.toFixed(1)} ms`);
