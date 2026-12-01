import {
  compareRequestSchema,
  encodeEnvelope,
  TRACE_EVENT,
  type RouteResult,
} from '@pathfinding/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createViewSync, type SyncedMap } from '../components/map/view-sync';
import { compareRoutes, fetchNearest } from '../lib/api';
import {
  canShowNetwork,
  decodeQuery,
  defaultQuery,
  encodeQuery,
  offeredOn,
  isHeavy,
  NATIONAL_GRAPH,
  pickPoint,
  randomPair,
  routeBetween,
  toggleAlgorithm,
  toRequest,
} from '../lib/map-state';
import { useMapStore } from '../lib/map-store';
import { buildTraceGeometry, filterRanges, segmentsOf } from '../lib/map-trace';
import { speedFor } from '../lib/playback';

const { frontier, expanded } = TRACE_EVENT;

describe('trace geometry', () => {
  // Vertices on a line at lon 0, 1, 2.
  const vertices = Float32Array.of(0, 10, 1, 11, 2, 12);
  const events = Int32Array.of(
    ...[frontier, 0, -1],
    ...[expanded, 0, -1],
    ...[frontier, 1, 0],
    ...[frontier, 2, 0],
    ...[expanded, 1, 0],
  );
  const { tree, frontier: dots } = buildTraceGeometry(events, vertices);

  it('draws a line to every expanded vertex from its predecessor', () => {
    expect(tree.length).toBe(1); // the source has none
    expect([...tree.source, ...tree.target]).toEqual([0, 10, 1, 11]);
    expect([...tree.shownAt]).toEqual([4]);
  });

  it('knows when each frontier vertex appears and is expanded', () => {
    expect([...dots.positions]).toEqual([0, 10, 1, 11, 2, 12]);
    expect([...dots.times]).toEqual([0, 1, 2, 4, 3, 2e9]);
  });

  it('shows at every position what the first events of the trace say', () => {
    const inside = (value: number, [low, high]: [number, number]) => value >= low && value <= high;
    for (let position = 0; position <= events.length / 3; position++) {
      const ranges = filterRanges(position);
      const visible = [0, 1, 2].filter(
        (i) =>
          inside(dots.times[2 * i]!, ranges.frontier[0]) &&
          inside(dots.times[2 * i + 1]!, ranges.frontier[1]),
      );
      // Replay by hand: pushed and not yet expanded.
      const open = new Set<number>();
      for (let e = 0; e < position; e++) {
        if (events[3 * e] === frontier) open.add(events[3 * e + 1]!);
        else open.delete(events[3 * e + 1]!);
      }
      expect(visible).toEqual([...open]);
      expect(inside(tree.shownAt[0]!, ranges.tree)).toBe(position > 4);
    }
  });

  it('splits road polylines into segments', () => {
    const segments = segmentsOf({
      starts: Uint32Array.of(0, 3, 5),
      points: Float32Array.of(0, 0, 1, 1, 2, 2, 5, 5, 6, 6),
    });
    expect(segments.length).toBe(3);
    expect([...segments.source]).toEqual([0, 0, 1, 1, 5, 5]);
    expect([...segments.target]).toEqual([1, 1, 2, 2, 6, 6]);
  });
});

describe('page state', () => {
  const full = {
    graphId: 'donetsk',
    source: 0,
    target: 7,
    algorithms: ['dijkstra' as const, 'wastar' as const],
    metric: 'time' as const,
    heuristic: 'equirectangular' as const,
    weight: 2,
    showNetwork: true,
  };

  it('round trips through the link', () => {
    expect(decodeQuery(encodeQuery(full), 'compare')).toEqual(full);
    expect(decodeQuery('', 'region')).toEqual(defaultQuery('region'));
  });

  it('falls back on nonsense and respects the number of algorithms of the page', () => {
    const bad = decodeQuery('g=../x&s=-1&t=1.5&a=nope&m=weight&he=manhattan&ww=7', 'compare');
    expect(bad).toEqual({ ...defaultQuery('compare'), weight: 3 });
    expect(decodeQuery(encodeQuery(full), 'region').algorithms).toEqual(['dijkstra']);
    // One algorithm is not a comparison.
    expect(decodeQuery('a=astar', 'compare').algorithms).toEqual(['dijkstra', 'astar']);
  });

  it('selects one algorithm on /region and two to four on /compare', () => {
    expect(toggleAlgorithm('region', ['dijkstra'], 'astar')).toEqual(['astar']);
    expect(toggleAlgorithm('compare', ['dijkstra', 'astar'], 'astar')).toEqual([
      'dijkstra',
      'astar',
    ]);
    expect(toggleAlgorithm('compare', ['bfs', 'dfs', 'astar', 'greedy'], 'wastar')).toHaveLength(4);
    expect(toggleAlgorithm('compare', ['bfs', 'dfs', 'astar'], 'bfs')).toEqual(['dfs', 'astar']);
  });

  it('offers the right graphs and network switch', () => {
    const kinds = ['test', 'city', 'oblast', 'union', 'national', 'full'] as const;
    expect(kinds.filter((k) => offeredOn('region', k))).toEqual(['city', 'oblast']);
    expect(kinds.filter((k) => offeredOn('national', k))).toEqual(['national']);
    expect(kinds.filter((k) => offeredOn('compare', k))).toEqual(kinds.slice(1));
    // The long routes and the whole country are available to compare, with a warning.
    expect(kinds.filter(isHeavy)).toEqual(['union', 'full']);
    expect([canShowNetwork('oblast'), canShowNetwork('union'), canShowNetwork('full')]).toEqual([
      true,
      false,
      false,
    ]);
  });

  it('keeps /national on the trunk roads with one algorithm and a ready route', () => {
    const query = defaultQuery('national');
    expect([query.graphId, query.algorithms]).toEqual([NATIONAL_GRAPH, ['astar']]);
    expect(decodeQuery('a=dijkstra.astar', 'national').algorithms).toEqual(['dijkstra']);
    expect(toggleAlgorithm('national', ['astar'], 'alt')).toEqual(['alt']);
    const anchors = [
      { name: 'Київ', vertex: 7 },
      { name: 'Львів', vertex: 42 },
    ];
    expect(routeBetween(anchors as never, 'Київ', 'Львів')).toEqual({ source: 7, target: 42 });
    expect(routeBetween(anchors as never, 'Київ', 'Лондон')).toBeUndefined();
  });

  it('takes points by clicks', () => {
    const empty = defaultQuery('region');
    expect(pickPoint(empty, 5)).toEqual({ source: 5, target: null });
    expect(pickPoint({ ...empty, source: 5 }, 9)).toEqual({ target: 9 });
    expect(pickPoint({ ...empty, source: 5 }, 5)).toEqual({});
    expect(pickPoint({ ...empty, source: 5, target: 9 }, 2)).toEqual({ source: 2, target: null });
  });

  it('draws two different random points', () => {
    for (const nodes of [2, 3, 100]) {
      for (const value of [0, 0.5, 0.999999]) {
        const { source, target } = randomPair(nodes, () => value);
        expect(source).not.toBe(target);
        expect(Math.max(source, target)).toBeLessThan(nodes);
      }
    }
  });

  it('builds a request the API accepts', () => {
    const parsed = compareRequestSchema.parse(toRequest(full));
    expect(parsed.runs.map((r) => r.options)).toMatchObject([
      { metric: 'time', heuristic: 'equirectangular', weight: undefined, trace: 'sampled' },
      { weight: 2 },
    ]);
  });
});

describe('map store', () => {
  const store = () => useMapStore.getState();
  it('takes the state of a page from its link only', () => {
    store().enter('compare', 'g=lviv&a=bfs.dfs.astar&s=1&t=2');
    expect([store().mode, store().query.graphId, store().query.algorithms.length]).toEqual([
      'compare',
      'lviv',
      3,
    ]);
    store().enter('region', '');
    expect(store().query).toEqual(defaultQuery('region'));
  });

  const outcome = [
    { result: { algorithm: 'dijkstra' } as RouteResult, events: new Int32Array(3 * 100_000) },
  ];

  it('keeps results while only the network is toggled, and drops them otherwise', () => {
    const asked = store().revision;
    store().setOutcomes(asked, outcome);
    expect(store().player).toMatchObject({ total: 100_000, speed: 500, playing: true });
    store().change({ showNetwork: true });
    expect(store().outcomes).toHaveLength(1);
    store().change({ metric: store().query.metric }); // not a change
    expect(store().outcomes).toHaveLength(1);
    store().change({ metric: 'time' });
    expect(store().outcomes).toEqual([]);
    store().setOutcomes(asked, outcome); // a late answer
    expect(store().outcomes).toEqual([]);
  });

  it('plays any trace in a few seconds', () => {
    for (const total of [1, 500, 20_000, 200_000]) {
      const frames = total / speedFor(total);
      expect(frames).toBeLessThanOrEqual(480);
    }
  });
});

describe('view sync', () => {
  const fake = () => {
    let listener = () => {};
    const map: SyncedMap & {
      view: { center: { lng: number; lat: number }; zoom: number };
      jumpTo: ReturnType<typeof vi.fn>;
      move(zoom: number): void;
    } = {
      view: { center: { lng: 0, lat: 0 }, zoom: 1 },
      on: (_: 'move', l: () => void) => (listener = l),
      off: () => (listener = () => {}),
      getCenter: () => map.view.center,
      getZoom: () => map.view.zoom,
      jumpTo: vi.fn((view: { center: { lng: number; lat: number }; zoom: number }) => {
        map.view = view;
        listener();
      }),
      move(zoom: number) {
        map.view = { center: { lng: zoom, lat: zoom }, zoom };
        listener();
      },
    };
    return map;
  };

  it('moves the other maps with the one the user moves, without echo', () => {
    const sync = createViewSync();
    const [a, b, c] = [fake(), fake(), fake()];
    sync.join(a);
    const leaveB = sync.join(b);
    a.move(7);
    sync.join(c); // a late map takes the current view
    expect([b.view.zoom, c.view.zoom]).toEqual([7, 7]);
    c.move(3);
    expect([a.view.zoom, b.view.zoom]).toEqual([3, 3]);
    expect(c.jumpTo).toHaveBeenCalledTimes(1); // only when it joined
    leaveB();
    a.move(9);
    expect([b.view.zoom, c.view.zoom]).toEqual([3, 9]);
  });
});

describe('API client of the map pages', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('splits a comparison into results with their own traces', async () => {
    const results = [
      { algorithm: 'dijkstra', trace: { offset: 0, length: 3 } },
      { algorithm: 'astar', trace: { offset: 3, length: 3 } },
    ];
    const bytes = encodeEnvelope({ results }, [Int32Array.of(1, 2, 3), Int32Array.of(4, 5, 6)]);
    vi.stubGlobal('fetch', () =>
      Promise.resolve(
        new Response(new Uint8Array(bytes), {
          headers: { 'content-type': 'application/octet-stream' },
        }),
      ),
    );
    const answers = await compareRoutes({ graphId: 'x', source: 0, target: 1, runs: [] });
    expect(answers.map((a) => [...a.events])).toEqual([
      [1, 2, 3],
      [4, 5, 6],
    ]);
  });

  it('reports an unreachable server by its code', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')));
    await expect(fetchNearest('x', 0, 0)).rejects.toMatchObject({ code: 'unreachable' });
  });
});

describe('traces of bidirectional searches', () => {
  it('build one tree per side and no line for the meeting point', () => {
    const { frontier, expanded, expandedBackward, meeting } = TRACE_EVENT;
    const events = Int32Array.from(
      [
        [frontier, 0, -1],
        [frontier, 2, -1],
        [expanded, 0, -1],
        [expandedBackward, 2, -1],
        [frontier, 1, 0],
        [expanded, 1, 0],
        [expandedBackward, 3, 2],
        [meeting, 1, 0],
      ].flat(),
    );
    const vertices = Float32Array.from([0, 0, 1, 1, 2, 2, 3, 3]);
    const { tree, backwardTree } = buildTraceGeometry(events, vertices);
    expect([tree.length, [...tree.shownAt]]).toEqual([1, [5]]);
    expect([backwardTree.length, [...backwardTree.shownAt]]).toEqual([1, [6]]);
  });
});
