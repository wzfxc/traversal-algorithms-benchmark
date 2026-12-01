/** A test database next to the development one, for the tests of this and other packages. */
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createDatabase } from './client';
import { loadRootEnv } from './env';

const PACKAGE_DIR = fileURLToPath(new URL('..', import.meta.url));

/**
 * Create the database if needed and bring its schema up to date. Test files run in parallel, so
 * each that writes should have a name of its own.
 */
export async function prepareTestDatabase(name = 'pathfinding_test'): Promise<string> {
  loadRootEnv();
  const main = process.env.DATABASE_URL;
  if (!main) throw new Error('DATABASE_URL is not set: copy .env.example to .env');
  const url = new URL(main);
  url.pathname = `/${name}`;

  const admin = createDatabase(main);
  try {
    const found = await admin.$queryRaw<unknown[]>`
      SELECT 1 FROM pg_database WHERE datname = ${name}`;
    if (found.length === 0) await admin.$executeRawUnsafe(`CREATE DATABASE ${name}`);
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
      cwd: PACKAGE_DIR,
      env: { ...process.env, DATABASE_URL: url.toString() },
      stdio: 'pipe',
    },
  );
  return url.toString();
}
