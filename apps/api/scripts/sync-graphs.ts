/** `pnpm db:sync-graphs`: copy the metadata of the graph files into the `graphs` table. */
import { Catalog } from '../src/catalog';
import { readConfig } from '../src/config';
import { createDatabase, syncGraphs } from '../src/db';
import { loadRootEnv } from '../src/env';

loadRootEnv();
const config = readConfig();
const catalog = await Catalog.read(config.graphsDir);
for (const problem of catalog.problems) console.warn(`skipped ${problem}`);

const db = createDatabase(config.databaseUrl);
try {
  const { missing } = await syncGraphs(db, catalog);
  console.log(`synchronized ${catalog.list().length} graphs from ${config.graphsDir}`);
  if (missing.length) console.warn(`in the database without files: ${missing.join(', ')}`);
} finally {
  await db.$disconnect();
}
