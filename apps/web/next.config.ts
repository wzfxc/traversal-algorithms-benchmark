import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { NextConfig } from 'next';

// Next.js reads `.env` next to the application; the project keeps one at the repository root.
const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const envFile = resolve(repoRoot, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const config: NextConfig = {
  // Do not let `next dev` write instruction files for AI agents into the project.
  agentRules: false,
  // A self-contained server for the Docker image.
  output: 'standalone',
  // Browsers ask for it whatever icon the page declares.
  rewrites: async () => [{ source: '/favicon.ico', destination: '/icon.svg' }],
  // Workspace packages are published as TypeScript sources.
  transpilePackages: ['@pathfinding/shared', '@pathfinding/grid', '@pathfinding/graph'],
  outputFileTracingRoot: repoRoot,
  turbopack: { root: repoRoot },
};

export default config;
