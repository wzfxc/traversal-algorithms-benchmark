import { createDatabase, syncGraphs } from '@pathfinding/db';
import { prepareTestDatabase } from '@pathfinding/db/testing';
import { loadGraph } from '@pathfinding/graph/node';
import {
  decodeEnvelope,
  decodeNetwork,
  packBits,
  TRACE_EVENT,
  type AlgorithmsResponse,
  type GraphSummary,
  type RouteResult,
} from '@pathfinding/shared';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp, type App } from '../src/app';
import { Catalog } from '../src/catalog';
import { readConfig } from '../src/config';
import { testGraphsDirectory } from './helpers';

let app: App;
let directory: string;
let databaseUrl: string;
let nodes: number;

beforeAll(async () => {
  directory = await testGraphsDirectory();
  databaseUrl = await prepareTestDatabase();
  const config = readConfig({
    DATABASE_URL: databaseUrl,
    GRAPHS_DIR: directory,
    ROUTE_WORKERS: '2',
    MAX_TRACE_EVENTS: '100',
  });
  app = await buildApp(config, { logger: false });
  nodes = (await loadGraph(join(directory, 'kopychyntsi.bin'))).n;
}, 60_000);

afterAll(async () => {
  await app?.close();
  await rm(directory, { recursive: true, force: true });
});

const get = (url: string, headers: Record<string, string> = {}) =>
  app.inject({ method: 'GET', url, headers });
const post = (url: string, payload: object) => app.inject({ method: 'POST', url, payload });
const route = (extra: object = {}) =>
  post('/api/route', {
    graphId: 'kopychyntsi',
    source: 0,
    target: nodes - 1,
    algorithm: 'dijkstra',
    ...extra,
  });

describe('information', () => {
  it('reports health with the database', async () => {
    const response = await get('/api/health');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: 'ok', database: 'ok', graphs: 2, workers: 2 });
  });

  it('describes the algorithms in Ukrainian and marks equirectangular inadmissible', async () => {
    const body = (await get('/api/algorithms')).json<AlgorithmsResponse>();
    expect(body.algorithms.map((a) => a.id)).toEqual([
      'bfs',
      'dfs',
      'dijkstra',
      'greedy',
      'astar',
      'wastar',
      'bidijkstra',
      'biastar',
      'alt',
      'jps',
    ]);
    expect(body.algorithms.at(-1)!.availableOn).toEqual(['grid']);
    expect(body.algorithms[2]!.description).toContain('Дейкстри');
    const admissible = Object.fromEntries(body.heuristics.map((h) => [h.id, h.admissible]));
    expect(admissible).toMatchObject({ haversine: true, equirectangular: false });
  });

  it('serves the OpenAPI documentation', async () => {
    expect((await get('/api/docs/')).statusCode).toBe(200);
    const spec = (await get('/api/docs/json')).json<{ paths: Record<string, unknown> }>();
    expect(Object.keys(spec.paths)).toEqual(
      expect.arrayContaining([
        '/api/health',
        '/api/algorithms',
        '/api/graphs',
        '/api/graphs/{id}/network',
        '/api/graphs/{id}/nearest',
        '/api/graphs/{id}/anchors',
        '/api/route',
        '/api/route/compare',
        '/api/grid/route',
      ]),
    );
  });

  it('allows the web origin', async () => {
    const response = await get('/api/graphs', { origin: 'http://localhost:3000' });
    expect(response.headers['access-control-allow-origin']).toBe('http://localhost:3000');
  });
});

describe('graphs', () => {
  it('lists the usable graphs', async () => {
    const { graphs } = (await get('/api/graphs')).json<{ graphs: GraphSummary[] }>();
    expect(graphs.map((g) => [g.id, g.kind])).toEqual([
      ['kopychyntsi', 'test'],
      ['whole', 'full'],
    ]);
    expect(graphs[0]).toMatchObject({ nodes, partial: false, partialReason: null });
    expect(graphs[0]!.keptRoadShare).toBeGreaterThan(0.9);
  });

  it('places the towns on the graph', async () => {
    const { anchors } = (await get('/api/graphs/kopychyntsi/anchors')).json<{
      anchors: { name: string; vertex: number; lat: number; lon: number }[];
    }>();
    expect(anchors[0]!.name).toBe('Копичинці');
    expect(anchors[0]!.lat).toBeCloseTo(49.1, 1);
  });

  it('snaps a point to the nearest vertex', async () => {
    const graph = await loadGraph(join(directory, 'kopychyntsi.bin'));
    const url = `/api/graphs/kopychyntsi/nearest?lat=${graph.lat[5]}&lon=${graph.lon[5]}`;
    expect((await get(url)).json()).toMatchObject({ vertex: 5, distanceMeters: 0 });
    expect((await get('/api/graphs/kopychyntsi/nearest?lat=95&lon=0')).statusCode).toBe(400);
  });

  it('sends the vertices, and the roads when asked, with an ETag', async () => {
    const plain = await get('/api/graphs/kopychyntsi/network');
    expect(plain.headers['content-type']).toBe('application/octet-stream');
    expect(decodeNetwork(plain.rawPayload).vertices.length).toBe(2 * nodes);
    expect(decodeNetwork(plain.rawPayload).lines).toBeUndefined();

    const drawn = await get('/api/graphs/kopychyntsi/network?lines=true');
    const { lines } = decodeNetwork(drawn.rawPayload);
    expect(lines!.starts.at(-1)).toBe(lines!.points.length / 2);
    expect(drawn.headers.etag).not.toBe(plain.headers.etag);

    const again = await get('/api/graphs/kopychyntsi/network', {
      'if-none-match': plain.headers.etag as string,
    });
    expect([again.statusCode, again.body]).toEqual([304, '']);
  });

  it('refuses to draw the roads of the full graph', async () => {
    const response = await get('/api/graphs/whole/network?lines=true');
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: 'network_too_large' } });
    expect((await get('/api/graphs/whole/network')).statusCode).toBe(200);
  });
});

describe('routes', () => {
  it('finds a route with its geometry', async () => {
    const response = await route();
    expect(response.statusCode).toBe(200);
    const result = response.json<RouteResult>();
    expect(result).toMatchObject({ found: true, optimal: true });
    expect(result.cost).toBeCloseTo(result.pathLengthMeters, 6);
    expect([result.path[0], result.path.at(-1)]).toEqual([0, nodes - 1]);
    expect(result.coordinates!.length).toBeGreaterThanOrEqual(result.path.length);
    expect(result.trace).toBeUndefined();
  });

  it('sends a sampled trace as binary data', async () => {
    const response = await route({ options: { trace: 'full' } });
    expect(response.headers['content-type']).toBe('application/octet-stream');
    const { body, data } = decodeEnvelope<RouteResult>(response.rawPayload);
    const trace = body.trace!;
    expect(trace.totalEvents).toBeGreaterThan(100);
    expect(trace.length / 3).toBeLessThanOrEqual(100); // MAX_TRACE_EVENTS
    expect(data.length).toBe(trace.length);
    expect([...data.subarray(0, 3)]).toEqual([TRACE_EVENT.frontier, 0, -1]);
  });

  it('compresses large responses', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/graphs/kopychyntsi/network?lines=true',
      headers: { 'accept-encoding': 'gzip' },
    });
    expect(response.headers['content-encoding']).toBe('gzip');
  });

  it('answers null cost when the search stops early', async () => {
    const result = (await route({ options: { maxExpanded: 1 } })).json<RouteResult>();
    expect(result).toMatchObject({ found: false, cost: null, path: [], coordinates: [] });
    expect(result.stats.limitReached).toBe(true);
  });

  it('compares algorithms on one pair, each with its own part of the trace data', async () => {
    const response = await post('/api/route/compare', {
      graphId: 'kopychyntsi',
      source: 0,
      target: nodes - 1,
      runs: [
        { algorithm: 'dijkstra', options: { trace: 'sampled' } },
        { algorithm: 'astar' },
        { algorithm: 'astar', options: { heuristic: 'equirectangular', trace: 'sampled' } },
      ],
    });
    const { body, data } = decodeEnvelope<{ results: RouteResult[] }>(response.rawPayload);
    const [dijkstra, astar, approximate] = body.results;
    expect(astar!.cost).toBeCloseTo(dijkstra!.cost!, 6);
    expect(astar!.trace).toBeUndefined();
    expect(approximate!.optimal).toBe(false);
    expect(approximate!.trace!.offset).toBe(dijkstra!.trace!.length);
    expect(data.length).toBe(dijkstra!.trace!.length + approximate!.trace!.length);
  });

  it.each([
    [{ graphId: 'nowhere' }, 404, 'graph_not_found'],
    [{ graphId: '../secret' }, 400, 'validation_error'],
    [{ source: 100_000 }, 400, 'invalid_request'],
    [{ target: -1 }, 400, 'validation_error'],
    [{ algorithm: 'teleport' }, 400, 'validation_error'],
    [{ options: { heuristic: 'manhattan' } }, 400, 'invalid_request'],
    [{ algorithm: 'wastar', options: { weight: 9 } }, 400, 'validation_error'],
  ])('rejects %o', async (change, status, code) => {
    const response = await route(change);
    expect([response.statusCode, response.json().error.code]).toEqual([status, code]);
  });

  it('answers errors in one format', async () => {
    const missing = await get('/api/nothing');
    expect([missing.statusCode, missing.json().error.code]).toEqual([404, 'not_found']);
    const malformed = await app.inject({
      method: 'POST',
      url: '/api/route',
      headers: { 'content-type': 'application/json' },
      payload: '{',
    });
    expect([malformed.statusCode, malformed.json().error.code]).toEqual([400, 'invalid_request']);
  });
});

describe('grid', () => {
  // 5 x 3 with a wall across the middle column except the bottom row.
  const walls = [0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0];
  const request = (extra: object = {}) =>
    post('/api/grid/route', {
      width: 5,
      height: 3,
      walls: Buffer.from(packBits(walls)).toString('base64'),
      start: 0,
      goal: 4,
      algorithm: 'astar',
      ...extra,
    });

  it('goes around the wall', async () => {
    const result = (await request()).json<RouteResult>();
    expect(result).toMatchObject({ found: true, optimal: true, cost: 8 });
    expect(result.path).toContain(12);
    expect(result.coordinates).toBeUndefined();
  });

  it('uses diagonals and cell weights', async () => {
    expect((await request({ diagonal: true })).json<RouteResult>().cost).toBeLessThan(8);
    const weights = Buffer.alloc(15, 1);
    weights[12] = 10; // the only gap becomes a swamp
    const result = (await request({ weights: weights.toString('base64') })).json<RouteResult>();
    expect(result.cost).toBe(17);
  });

  it('reports a goal that is walled off', async () => {
    const closed = [...walls];
    closed[12] = 1;
    const response = await request({ walls: Buffer.from(packBits(closed)).toString('base64') });
    expect(response.json()).toMatchObject({ found: false, cost: null });
  });

  it.each([
    [{ start: 2 }, /walls/],
    [{ goal: 15 }, /outside/],
    [{ walls: 'AA==' }, /2 bytes/],
    [{ weights: Buffer.alloc(15).toString('base64') }, /at least 1/],
    [{ options: { metric: 'time' } }, /length/],
    [{ options: { heuristic: 'haversine' } }, /does not fit/],
    [{ width: 301 }, /width/],
  ])('rejects %o', async (change, message) => {
    const response = await request(change);
    expect(response.statusCode).toBe(400);
    expect(response.json().error.message).toMatch(message);
  });
});

describe('graphs table', () => {
  it('is synchronized from the metadata files', async () => {
    const database = createDatabase(databaseUrl);
    try {
      await database.graph.deleteMany();
      await database.graph.create({
        data: {
          id: 'gone',
          kind: 'oblast',
          nameUk: 'Немає',
          nodes: 1,
          edges: 1,
          bbox: [0, 0, 0, 0],
          centerLat: 0,
          centerLon: 0,
          fileSha256: '',
          builtAt: new Date(),
        },
      });
      const catalog = await Catalog.read(directory);
      expect(catalog.problems).toHaveLength(1);
      expect(await syncGraphs(database, catalog.list())).toEqual({ missing: ['gone'] });
      await syncGraphs(database, catalog.list()); // idempotent
      const rows = await database.graph.findMany({ orderBy: { id: 'asc' } });
      expect(rows.map((r) => [r.id, r.kind])).toEqual([
        ['gone', 'oblast'],
        ['kopychyntsi', 'test'],
        ['whole', 'full'],
      ]);
      expect(rows[1]).toMatchObject({ nodes, partial: false });
    } finally {
      await database.$disconnect();
    }
  });
});
