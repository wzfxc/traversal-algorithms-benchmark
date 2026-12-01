/** `pnpm db:sync-graphs`: copy the metadata of the graph files into the `graphs` table. */
import { resolve } from 'node:path';

import { readGraphMetas } from '@pathfinding/graph/node';

import { createDatabase, loadRootEnv, REPO_ROOT, syncGraphs } from '../src';

loadRootEnv();
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set: copy .env.example to .env');
const directory = resolve(REPO_ROOT, process.env.GRAPHS_DIR ?? './data/graphs');

const { graphs, problems } = await readGraphMetas(directory);
for (const problem of problems) console.warn(`skipped ${problem}`);

const db = createDatabase(url);
try {
  const { missing } = await syncGraphs(db, graphs);
  console.log(`synchronized ${graphs.length} graphs from ${directory}`);
  if (missing.length) console.warn(`in the database without files: ${missing.join(', ')}`);
} finally {
  await db.$disconnect();
}
