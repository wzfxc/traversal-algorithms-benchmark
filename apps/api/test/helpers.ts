/** Test graphs in a temporary directory and a test database next to the development one. */
import { execFileSync } from 'node:child_process';
import { copyFile, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createDatabase } from '../src/db';
import { loadRootEnv, REPO_ROOT } from '../src/env';

const API_DIR = fileURLToPath(new URL('..', import.meta.url));
const TEST_DATABASE = 'pathfinding_test';

/**
 * The committed test city twice: as it is, and posing as a `full` graph (whose roads the API
 * must refuse to draw). Plus a broken metadata file, which must be skipped.
 */
export async function testGraphsDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'pathfinding-graphs-'));
  const source = join(REPO_ROOT, 'data', 'graphs', 'kopychyntsi');
  const meta = JSON.parse(await readFile(`${source}.meta.json`, 'utf8')) as object;
  for (const [id, extra] of [
    ['kopychyntsi', {}],
    ['whole', { id: 'whole', kind: 'full', name_uk: 'Усе' }],
  ] as const) {
    await copyFile(`${source}.bin`, join(directory, `${id}.bin`));
    await writeFile(join(directory, `${id}.meta.json`), JSON.stringify({ ...meta, ...extra }));
  }
  await writeFile(join(directory, 'broken.meta.json'), '{}');
  return directory;
}

/** Create the test database if needed and bring its schema up to date. */
export async function prepareTestDatabase(): Promise<string> {
  loadRootEnv();
  const main = process.env.DATABASE_URL;
  if (!main) throw new Error('DATABASE_URL is not set: copy .env.example to .env');
  const url = new URL(main);
  url.pathname = `/${TEST_DATABASE}`;

  const admin = createDatabase(main);
  try {
    const found = await admin.$queryRaw<unknown[]>`
      SELECT 1 FROM pg_database WHERE datname = ${TEST_DATABASE}`;
    if (found.length === 0) await admin.$executeRawUnsafe(`CREATE DATABASE ${TEST_DATABASE}`);
  } catch (cause) {
    throw new Error('The test database is unreachable: run `docker compose up -d db`', { cause });
  } finally {
    await admin.$disconnect();
  }

  const prisma = createRequire(import.meta.url).resolve('prisma/package.json');
  execFileSync(
    process.execPath,
    [join(dirname(prisma), 'build', 'index.js'), 'migrate', 'deploy'],
    {
      cwd: API_DIR,
      env: { ...process.env, DATABASE_URL: url.toString() },
      stdio: 'pipe',
    },
  );
  return url.toString();
}
