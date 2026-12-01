import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = fileURLToPath(new URL('../../..', import.meta.url));

/** Read `.env` of the repository root; variables already set in the environment win. */
export function loadRootEnv(): void {
  const path = resolve(REPO_ROOT, '.env');
  if (existsSync(path)) process.loadEnvFile(path);
}
