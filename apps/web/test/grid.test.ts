import { encodeEnvelope, gridRouteRequestSchema, unpackBits } from '@pathfinding/shared';
import { describe, expect, it } from 'vitest';

import { readSearchResponse } from '../lib/api';
import {
  cellsBetween,
  emptyGrid,
  generate,
  isSupported,
  moveEndpoint,
  paint,
  toRequest,
  type SearchSettings,
} from '../lib/grid-model';
import { decodeState, encodeState, type PageState } from '../lib/url-state';
import { DEFAULT_PAGE, useGridStore } from '../lib/store';

const settings: SearchSettings = { diagonal: false, heuristic: 'auto', weight: 1.5 };

describe('editing', () => {
  it('paints walls and swamps but never over start or goal', () => {
    const grid = emptyGrid(10, 5);
    const walled = paint(grid, [0, 1, grid.start, grid.goal], 'wall');
    expect([walled.walls[0], walled.walls[1], walled.walls[grid.start]]).toEqual([1, 1, 0]);
    const swamp = paint(walled, [0], 'swamp');
    expect([swamp.walls[0], swamp.swamps[0]]).toEqual([0, 1]);
    expect(paint(swamp, [0, 1], 'erase').walls[1]).toBe(0);
    expect(paint(grid, [0], 'erase')).toBe(grid); // nothing changed
  });

  it('moves the endpoints, clearing the new cell, and never onto each other', () => {
    const grid = paint(emptyGrid(10, 5), [3], 'wall');
    const moved = moveEndpoint(grid, 'start', 3);
    expect([moved.start, moved.walls[3]]).toEqual([3, 0]);
    expect(moveEndpoint(grid, 'goal', grid.start)).toBe(grid);
  });

  it('leaves no gaps in a fast stroke', () => {
    const line = cellsBetween(10, 0, 37);
    expect([line[0], line.at(-1)]).toEqual([0, 37]);
    line.slice(1).forEach((cell, i) => {
      expect(Math.abs((cell % 10) - (line[i]! % 10))).toBeLessThanOrEqual(1);
      expect(Math.abs(Math.floor(cell / 10) - Math.floor(line[i]! / 10))).toBeLessThanOrEqual(1);
    });
    expect(cellsBetween(10, 5, 5)).toEqual([5]);
  });

  it.each([
    [21, 15],
    [20, 14],
    [2, 2],
  ])('generates layouts with free endpoints on %i x %i', (width, height) => {
    for (const source of [
      { type: 'maze', seed: 3 },
      { type: 'random', density: 0.5, seed: 3 },
    ] as const) {
      const grid = generate(emptyGrid(width, height), source);
      expect([grid.walls[grid.start], grid.walls[grid.goal]]).toEqual([0, 0]);
      expect(grid.start).not.toBe(grid.goal);
    }
  });

  it('builds a request the API accepts', () => {
    const grid = paint(paint(emptyGrid(300, 300), [1, 2], 'wall'), [4], 'swamp');
    const request = toRequest(grid, 'wastar', { ...settings, heuristic: 'octile' });
    const parsed = gridRouteRequestSchema.parse(request);
    expect(parsed.options).toMatchObject({ heuristic: 'octile', weight: 1.5, trace: 'sampled' });
    const walls = unpackBits(new Uint8Array(Buffer.from(parsed.walls, 'base64')), 90_000);
    expect([walls[0], walls[1], walls[2], walls[3]]).toEqual([0, 1, 1, 0]);
    const weights = Buffer.from(parsed.weights!, 'base64');
    expect([weights.length, weights[3], weights[4]]).toEqual([90_000, 1, 5]);
    expect(toRequest(emptyGrid(4, 4), 'bfs', settings)).toMatchObject({
      weights: undefined,
      options: { heuristic: undefined, weight: undefined },
    });
  });
});

describe('page state in the link', () => {
  const fallback: PageState = { grid: emptyGrid(40, 25), settings, algorithms: ['astar'] };
  const roundTrip = (state: PageState) => decodeState(encodeState(state).query, fallback);

  it('keeps a hand-drawn field and the settings', () => {
    let grid = paint(paint(emptyGrid(31, 17), [0, 5, 100], 'wall'), [7, 8], 'swamp');
    grid = moveEndpoint(grid, 'goal', 200);
    const state: PageState = {
      grid,
      settings: { diagonal: true, heuristic: 'euclidean', weight: 2.5 },
      algorithms: ['dijkstra', 'bfs'],
    };
    expect(roundTrip(state)).toEqual(state);
  });

  it('keeps a generated field by its seed, however large', () => {
    for (const source of [
      { type: 'maze', seed: 5 },
      { type: 'random', density: 0.3, seed: 9 },
    ] as const) {
      const state = { ...fallback, grid: generate(emptyGrid(300, 300), source) };
      const { query, truncated } = encodeState(state);
      expect(query.length).toBeLessThan(200);
      expect(truncated).toBe(false);
      expect(roundTrip(state)).toEqual(state);
    }
  });

  it('says when a drawing is too large for a link', () => {
    const state = { ...fallback, grid: paint(emptyGrid(300, 300), [0], 'wall') };
    expect(encodeState(state).truncated).toBe(true);
    expect(roundTrip(state).grid.walls[0]).toBe(0);
  });

  it('falls back on nonsense', () => {
    expect(decodeState('', fallback)).toEqual(fallback);
    const state = decodeState(
      'w=9999&h=abc&s=-1&g=1e9&a=teleport.astar.astar&he=x&ww=99&walls=!!!&gen=maze:x',
      fallback,
    );
    expect([state.grid.width, state.grid.height]).toEqual([300, 25]);
    expect(state.algorithms).toEqual(['astar']);
    expect(state.settings).toEqual({ diagonal: false, heuristic: 'auto', weight: 3 });
    expect(state.grid.walls.some(Boolean)).toBe(false);
  });
});

describe('API responses', () => {
  const respond = (body: BodyInit, type: string, status = 200) =>
    new Response(body, { status, headers: { 'content-type': type } });

  it('reads JSON and the binary envelope', async () => {
    const plain = await readSearchResponse(respond('{"found":true}', 'application/json'));
    expect(plain).toEqual({ result: { found: true }, events: new Int32Array(0) });

    const trace = { offset: 0, length: 3, totalEvents: 1, stride: 1 };
    const bytes = encodeEnvelope({ found: true, trace }, [Int32Array.of(0, 4, -1)]);
    const binary = await readSearchResponse(
      respond(new Uint8Array(bytes), 'application/octet-stream'),
    );
    expect([...binary.events]).toEqual([0, 4, -1]);
  });

  it('turns an error body into an error with its code', async () => {
    const body = '{"error":{"code":"server_busy","message":"Too many"}}';
    await expect(readSearchResponse(respond(body, 'application/json', 503))).rejects.toMatchObject({
      code: 'server_busy',
      message: 'Too many',
    });
    await expect(readSearchResponse(respond('<html>', 'text/html', 502))).rejects.toMatchObject({
      code: 'http_error',
    });
  });
});

describe('page store', () => {
  const store = () => useGridStore.getState();
  const outcome = () => [
    { algorithm: 'astar' as const, result: {} as never, events: Int32Array.of(0, 1, -1) },
  ];

  it('drops results when the question changes, and late answers', () => {
    const asked = store().revision;
    store().setOutcomes(asked, outcome());
    expect([store().outcomes.length, store().player.total]).toEqual([1, 1]);
    store().setSettings({ diagonal: true });
    expect([store().outcomes.length, store().player.total]).toEqual([0, 0]);
    store().setOutcomes(asked, outcome()); // the answer to the old question
    expect(store().outcomes).toEqual([]);
  });

  it('keeps between one and four algorithms selected', () => {
    for (const id of ['dijkstra', 'bfs', 'dfs', 'greedy'] as const) store().toggleAlgorithm(id);
    expect(store().algorithms).toEqual(['astar', 'dijkstra', 'bfs', 'dfs']);
    for (const id of ['astar', 'dijkstra', 'bfs', 'dfs'] as const) store().toggleAlgorithm(id);
    expect(store().algorithms).toEqual(['dfs']);
  });
});

describe('algorithms a grid supports', () => {
  it('offer JPS only with diagonals and without swamps', () => {
    const plain = emptyGrid(5, 5);
    const swamped = paint(plain, [0], 'swamp');
    expect(isSupported('jps', plain, true)).toBe(true);
    expect(isSupported('jps', plain, false)).toBe(false);
    expect(isSupported('jps', swamped, true)).toBe(false);
    expect(isSupported('astar', swamped, false)).toBe(true);
  });

  it('drop JPS when a change takes it away, and keep the roads-only ones out of links', () => {
    const store = useGridStore.getState();
    store.load({ ...DEFAULT_PAGE, settings: { ...DEFAULT_PAGE.settings, diagonal: true } });
    store.toggleAlgorithm('jps');
    expect(useGridStore.getState().algorithms).toContain('jps');
    store.setSettings({ diagonal: false });
    expect(useGridStore.getState().algorithms).not.toContain('jps');
    expect(decodeState('a=alt.astar', DEFAULT_PAGE).algorithms).toEqual(['astar']);
  });
});
