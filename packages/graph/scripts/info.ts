/**
 * Print the size and load time of graphs: `pnpm graph:info chernivtsi` or `pnpm graph:info --all`.
 * Fails if a graph cannot be read or does not match its metadata.
 */
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadGraph } from '../src/node';

const argument = process.argv[2];
if (!argument) {
  console.error('Usage: pnpm graph:info <graph id | --all>');
  process.exit(1);
}

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
const directory = resolve(repoRoot, process.env.GRAPHS_DIR ?? 'data/graphs');
const suffix = '.meta.json';
const ids =
  argument === '--all'
    ? (await readdir(directory))
        .filter((file) => file.endsWith(suffix))
        .map((file) => file.slice(0, -suffix.length))
    : [argument];

let failed = 0;
for (const id of ids) {
  const meta = JSON.parse(await readFile(resolve(directory, id + suffix), 'utf8')) as {
    nodes: number;
    edges: number;
  };
  const started = process.hrtime.bigint();
  const graph = await loadGraph(resolve(directory, `${id}.bin`));
  const loadMs = Number(process.hrtime.bigint() - started) / 1e6;
  const matches = graph.n === meta.nodes && graph.m === meta.edges;
  if (!matches) failed++;
  console.log(
    `${id}: N = ${graph.n}, M = ${graph.m}, loaded in ${loadMs.toFixed(1)} ms` +
      (matches ? '' : '  <- DOES NOT MATCH METADATA'),
  );
}
console.log(`${ids.length - failed} of ${ids.length} graphs read and match their metadata`);
process.exit(failed ? 1 : 0);
