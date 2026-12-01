import { resolve } from 'node:path';

import { REPO_ROOT } from '@pathfinding/db';
import { z } from 'zod';

const positive = z.coerce.number().int().positive();

const schema = z.object({
  API_HOST: z.string().default('127.0.0.1'),
  API_PORT: z.coerce.number().int().min(0).max(65535).default(4000),
  WEB_ORIGIN: z.string().default('http://localhost:3000'),
  DATABASE_URL: z.string().min(1),
  GRAPHS_DIR: z.string().default('./data/graphs'),
  GRAPH_CACHE_MB: positive.default(1024),
  ROUTE_WORKERS: positive.default(2),
  ROUTE_TIMEOUT_MS: positive.default(30_000),
  MAX_TRACE_EVENTS: z.coerce.number().int().min(2).default(200_000),
});

export type Config = ReturnType<typeof readConfig>;

export function readConfig(environment: Record<string, string | undefined> = process.env) {
  const values = schema.parse(environment);
  return {
    host: values.API_HOST,
    port: values.API_PORT,
    webOrigin: values.WEB_ORIGIN,
    databaseUrl: values.DATABASE_URL,
    /** Relative paths resolve from the repository root. */
    graphsDir: resolve(REPO_ROOT, values.GRAPHS_DIR),
    graphCacheBytes: values.GRAPH_CACHE_MB * 1024 * 1024,
    routeWorkers: values.ROUTE_WORKERS,
    routeTimeoutMs: values.ROUTE_TIMEOUT_MS,
    maxTraceEvents: values.MAX_TRACE_EVENTS,
  };
}
