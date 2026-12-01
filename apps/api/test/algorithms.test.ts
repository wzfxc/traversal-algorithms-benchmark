import { packBits, type RouteResult } from '@pathfinding/shared';
import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp, type App } from '../src/app';
import { readConfig } from '../src/config';
import { testGraphsDirectory } from './helpers';

/** The algorithms of stage 8 through HTTP. Searches need no database. */
let app: App;
let directory: string;

beforeAll(async () => {
  directory = await testGraphsDirectory();
  app = await buildApp(
    readConfig({
      DATABASE_URL: 'postgresql://nobody@127.0.0.1:1/none',
      GRAPHS_DIR: directory,
      ROUTE_WORKERS: '1',
    }),
    { logger: false },
  );
}, 60_000);

afterAll(async () => {
  await app?.close();
  await rm(directory, { recursive: true, force: true });
});

const post = (url: string, payload: object) => app.inject({ method: 'POST', url, payload });

describe('on a road graph', () => {
  const compare = (metric: 'length' | 'time') =>
    post('/api/route/compare', {
      graphId: 'kopychyntsi',
      source: 0,
      target: 150,
      runs: ['dijkstra', 'bidijkstra', 'biastar', 'alt'].map((algorithm) => ({
        algorithm,
        options: { metric },
      })),
    });

  it('computes the landmarks of ALT on first use and caches them on disk', async () => {
    for (const metric of ['length', 'time', 'length'] as const) {
      const response = await compare(metric);
      expect(response.statusCode, response.body).toBe(200);
      const { results } = response.json<{ results: RouteResult[] }>();
      for (const result of results) {
        expect(result.optimal).toBe(true);
        expect(result.cost).toBeCloseTo(results[0]!.cost!, 6);
      }
    }
    expect((await readdir(join(directory, 'landmarks'))).sort()).toEqual([
      'kopychyntsi.length.16.avoid.42.alt',
      'kopychyntsi.time.16.avoid.42.alt',
    ]);
    const health = (await app.inject('/api/health')).json<{
      cache: { graphs: { id: string }[] };
    }>();
    expect(health.cache.graphs.map((g) => g.id)).toContain('kopychyntsi#alt-length');
  }, 60_000);

  it('refuses a grid-only algorithm', async () => {
    const response = await post('/api/route', {
      graphId: 'kopychyntsi',
      source: 0,
      target: 1,
      algorithm: 'jps',
    });
    expect(response.statusCode).toBe(400);
  });
});

describe('on a grid', () => {
  const grid = (algorithm: string, extra: object = {}) =>
    post('/api/grid/route', {
      width: 8,
      height: 8,
      walls: Buffer.from(packBits(new Uint8Array(64))).toString('base64'),
      start: 0,
      goal: 63,
      diagonal: true,
      algorithm,
      ...extra,
    });
  const swamp = Buffer.from(new Uint8Array(64).map((_, i) => (i === 27 ? 5 : 1))).toString(
    'base64',
  );

  it('runs JPS and the bidirectional searches', async () => {
    for (const algorithm of ['jps', 'bidijkstra', 'biastar']) {
      const result = (await grid(algorithm)).json<RouteResult>();
      expect(result.cost, algorithm).toBeCloseTo(7 * Math.SQRT2, 5);
      expect(result.path).toHaveLength(8);
      expect(result.optimal).toBe(true);
    }
  });

  it('refuses JPS without diagonals or with swamps, and ALT altogether', async () => {
    expect((await grid('jps', { diagonal: false })).statusCode).toBe(400);
    expect((await grid('jps', { weights: swamp })).statusCode).toBe(400);
    expect((await grid('alt')).statusCode).toBe(400);
  });
});
