import { createDatabase, publicError, queueExperiment } from '@pathfinding/db';
import { prepareTestDatabase } from '@pathfinding/db/testing';
import { ConfigError, CSV_COLUMNS } from '@pathfinding/experiments';
import {
  ONLINE_LIMITS,
  type Experiment,
  type ExperimentRun,
  type ExperimentSummary,
} from '@pathfinding/shared';
import { rm } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp, type App } from '../src/app';
import { readConfig } from '../src/config';
import { testGraphsDirectory } from './helpers';

let app: App;
let directory: string;
let databaseUrl: string;

// A database of its own: the queue must not see experiments of other test files.
beforeAll(async () => {
  directory = await testGraphsDirectory();
  databaseUrl = await prepareTestDatabase('pathfinding_test_experiments');
  const database = createDatabase(databaseUrl);
  await database.experiment.deleteMany();
  await database.$disconnect();
  app = await buildApp(
    readConfig({ DATABASE_URL: databaseUrl, GRAPHS_DIR: directory, ROUTE_WORKERS: '1' }),
    { logger: false },
  );
  await app.ready();
}, 60_000);

afterAll(async () => {
  await app?.close();
  await rm(directory, { recursive: true, force: true });
});

const get = (url: string) => app.inject({ method: 'GET', url });
const post = (payload: object) => app.inject({ method: 'POST', url: '/api/experiments', payload });

const request = {
  name: 'online',
  graphs: ['kopychyntsi'],
  algorithms: [{ algorithm: 'dijkstra' }, { algorithm: 'astar' }, { algorithm: 'dfs' }],
  pairs: 12,
  repeats: 2,
};

async function finished(id: number): Promise<Experiment> {
  for (;;) {
    const experiment = (await get(`/api/experiments/${id}`)).json<Experiment>();
    if (experiment.status === 'done' || experiment.status === 'failed') return experiment;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

describe('online experiments', () => {
  let id: number;

  it('are queued, run and report their environment', async () => {
    const response = await post(request);
    expect(response.statusCode).toBe(201);
    id = response.json<Experiment>().id;
    expect(response.json()).toMatchObject({ source: 'web', progress: { total: 12 } });

    const experiment = await finished(id);
    expect(experiment).toMatchObject({
      status: 'done',
      error: null,
      progress: { done: 12, total: 12 },
    });
    expect(experiment.sessions).toHaveLength(1);
    expect(experiment.sessions[0]!.node).toBe(process.version);
    expect(['ac', 'battery', 'unknown']).toContain(experiment.sessions[0]!.power.source);
    const list = (await get('/api/experiments')).json<{ experiments: Experiment[] }>();
    expect(list.experiments.map((e) => e.id)).toContain(id);
  }, 60_000);

  it('summarize every algorithm', async () => {
    const summary = (await get(`/api/experiments/${id}/summary`)).json<ExperimentSummary>();
    expect(summary.rows.map((r) => r.algorithm).sort()).toEqual(['astar', 'dfs', 'dijkstra']);
    for (const row of summary.rows) {
      expect(row).toMatchObject({ graphId: 'kopychyntsi', count: 12, found: 12 });
      expect(row.timeMs.p25).toBeLessThanOrEqual(row.timeMs.median);
      expect(row.expanded.median).toBeLessThanOrEqual(row.expanded.max);
    }
    const dijkstra = summary.rows.find((r) => r.algorithm === 'dijkstra')!;
    expect(dijkstra.optimalShare).toBe(1);
    expect(summary.rows.find((r) => r.algorithm === 'astar')!.heuristic).toBe('haversine');
    const ranked = summary.ranks.filter((r) => r.algorithm === 'dijkstra');
    expect(ranked.reduce((sum, r) => sum + r.count, 0)).toBe(12);
  });

  it('list raw runs with filters and pages', async () => {
    const page = (await get(`/api/experiments/${id}/runs?algorithm=astar&limit=5&offset=10`)).json<{
      total: number;
      runs: ExperimentRun[];
    }>();
    expect(page.total).toBe(12);
    expect(page.runs).toHaveLength(2);
    expect(page.runs.every((r) => r.algorithm === 'astar')).toBe(true);
    expect((await get(`/api/experiments/${id}/runs?graphId=whole`)).json()).toMatchObject({
      total: 0,
    });
  });

  it('export CSV with a line per run', async () => {
    const response = await get(`/api/experiments/${id}/export.csv`);
    expect(response.headers['content-type']).toContain('text/csv');
    const lines = response.body.trimEnd().split('\n');
    expect(lines).toHaveLength(1 + 12 * 3);
    expect(lines[0]).toBe(CSV_COLUMNS.join(','));
  });

  it('are refused above the limits or with unknown graphs', async () => {
    for (const bad of [
      { pairs: 201 },
      { graphs: ['nowhere'] },
      { algorithms: [{ algorithm: 'astar', heuristic: 'manhattan' }] },
      { sampling: 'rank' },
      { graphs: ['grid-random-1024x1024-d20-s1'] },
    ]) {
      expect((await post({ ...request, ...bad })).statusCode).toBe(400);
    }
    expect((await get('/api/experiments/999999')).statusCode).toBe(404);
    expect((await get('/api/docs/json')).statusCode).toBe(200);
  });

  it('are refused when too many are waiting', async () => {
    const database = createDatabase(databaseUrl);
    const { config } = (await get(`/api/experiments/${id}`)).json<Experiment>();
    // `running` rows that no worker owns: the runner takes only queued ones.
    await database.experiment.createMany({
      data: Array.from({ length: ONLINE_LIMITS.queued }, () => ({
        name: 'waiting',
        source: 'web' as const,
        status: 'running' as const,
        config,
      })),
    });
    const response = await post(request);
    expect(response.statusCode).toBe(429);
    expect(response.json()).toMatchObject({ error: { code: 'queue_full' } });
    await database.experiment.deleteMany({ where: { name: 'waiting' } });

    // One place left and several requests at once: only one of them may take it.
    await database.experiment.createMany({
      data: Array.from({ length: ONLINE_LIMITS.queued - 1 }, () => ({
        name: 'waiting',
        source: 'web' as const,
        status: 'running' as const,
        config,
      })),
    });
    const limit = ONLINE_LIMITS.queued;
    const stored = { ...config, name: 'waiting' };
    const ids = await Promise.all(
      Array.from({ length: 5 }, () => queueExperiment(database, stored, limit)),
    );
    expect(ids.filter((value) => value !== undefined)).toHaveLength(1);
    await database.experiment.deleteMany({ where: { name: 'waiting' } });
    await database.$disconnect();
  });

  it('show only messages meant for the user', () => {
    expect(publicError(new ConfigError('Graph is missing'))).toBe('Graph is missing');
    expect(publicError(new Error('postgresql://user:secret@host'))).not.toContain('secret');
  });

  it('fail with a reason when a graph was rebuilt', async () => {
    const database = createDatabase(databaseUrl);
    const { config } = (await get(`/api/experiments/${id}`)).json<Experiment>();
    const stale = {
      ...config,
      plan: { ...config.plan, graphs: [{ ...config.plan.graphs[0]!, fileSha256: 'other' }] },
    };
    const row = await database.experiment.create({
      data: { name: 'stale', source: 'web', status: 'running', config: stale },
    });
    await database.$disconnect();

    // As after a restart: the runner requeues it and finds that it cannot continue.
    const second = await buildApp(
      readConfig({ DATABASE_URL: databaseUrl, GRAPHS_DIR: directory, ROUTE_WORKERS: '1' }),
      { logger: false },
    );
    try {
      await second.ready();
      expect(await finished(row.id)).toMatchObject({
        status: 'failed',
        error: expect.stringContaining('rebuilt'),
      });
    } finally {
      await second.close();
    }
  }, 60_000);
});
