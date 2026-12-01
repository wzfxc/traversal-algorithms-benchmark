import { readFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { buildLandmarks } from '@pathfinding/algorithms/node';
import { parseGraph } from '@pathfinding/graph';
import { loadGraph, loadSharedGraph } from '@pathfinding/graph/node';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { REPO_ROOT } from '@pathfinding/db';

import { Catalog } from '../src/catalog';
import { readConfig } from '../src/config';
import { networkOf, pathCoordinates } from '../src/geometry';
import { GraphCache } from '../src/graph-cache';
import { RouteService } from '../src/route-service';
import type { SearchTask } from '../src/tasks';
import { createSearch } from '../src/worker';
import { testGraphsDirectory } from './helpers';

let directory: string;
let catalog: Catalog;

beforeAll(async () => {
  directory = await testGraphsDirectory();
  catalog = await Catalog.read(directory);
});

afterAll(() => rm(directory, { recursive: true, force: true }));

describe('GraphCache', () => {
  const counting = () => {
    const loads: string[] = [];
    return {
      loads,
      load: (path: string) => {
        loads.push(path.replaceAll('\\', '/').split('/').pop()!);
        return loadSharedGraph(path);
      },
    };
  };

  it('loads a graph once for concurrent and later requests', async () => {
    const { loads, load } = counting();
    const cache = new GraphCache(catalog, 1e9, { load });
    const [a, b] = await Promise.all([cache.get('kopychyntsi'), cache.get('kopychyntsi')]);
    expect(a).toBe(b);
    expect(await cache.get('kopychyntsi')).toBe(a);
    expect(loads).toEqual(['kopychyntsi.bin']);
    expect(a.buffer).toBeInstanceOf(SharedArrayBuffer);
    expect(a.graph.targets.buffer).toBe(a.buffer);
    expect(a.nearest()).toBe(a.nearest());
    expect(cache.status().usedBytes).toBeGreaterThan(a.buffer.byteLength);
  });

  it('evicts the least recently used graph when over the limit', async () => {
    const { loads, load } = counting();
    const cache = new GraphCache(catalog, 1, { load });
    await cache.get('kopychyntsi');
    await cache.get('whole'); // does not fit next to the first one
    expect(cache.status().graphs.map((g) => g.id)).toEqual(['whole']);
    await cache.get('kopychyntsi');
    expect(loads).toEqual(['kopychyntsi.bin', 'whole.bin', 'kopychyntsi.bin']);
  });

  it('stays within the limit when different graphs are requested at once', async () => {
    const one = catalog.get('kopychyntsi');
    const size = one.file_size + 12 * one.nodes;
    let running = 0;
    const seen: { running: number; usedBytes: number }[] = [];
    // Room for one of the two graphs, not for both.
    const cache: GraphCache = new GraphCache(catalog, size * 1.5, {
      load: async (path) => {
        seen.push({ running: ++running, usedBytes: cache.status().usedBytes });
        const loaded = await loadSharedGraph(path);
        running--;
        return loaded;
      },
    });
    const [a, b] = await Promise.all([cache.get('kopychyntsi'), cache.get('whole')]);
    expect([a.meta.id, b.meta.id]).toEqual(['kopychyntsi', 'whole']);
    expect(seen.map((s) => s.running)).toEqual([1, 1]);
    // Each load saw only its own reservation: the first graph had left before the second.
    for (const { usedBytes } of seen) expect(usedBytes).toBeLessThanOrEqual(size * 1.5);
    expect(cache.status().graphs.map((g) => g.id)).toEqual(['whole']);
  });

  it('warns about a graph larger than the whole limit, with both sizes', async () => {
    const meta = catalog.get('kopychyntsi');
    const size = meta.file_size + 12 * meta.nodes;
    const warnings: object[] = [];
    const collect = (details: object) => void warnings.push(details);

    await new GraphCache(catalog, size, { warn: collect }).get('kopychyntsi');
    expect(warnings).toEqual([]);
    const small = new GraphCache(catalog, size - 1, { warn: collect });
    await small.get('kopychyntsi');
    await small.get('kopychyntsi'); // cached: no second warning
    expect(warnings).toEqual([{ graph: 'kopychyntsi', graphBytes: size, limitBytes: size - 1 }]);
  });

  it('forgets a failed load, so that it can be retried', async () => {
    let fail = true;
    const cache = new GraphCache(catalog, 1e9, {
      load: (path) => (fail ? Promise.reject(new Error('disk error')) : loadSharedGraph(path)),
    });
    await expect(cache.get('kopychyntsi')).rejects.toThrow('disk error');
    fail = false;
    await expect(cache.get('kopychyntsi')).resolves.toBeDefined();
  });

  it('does not know graphs without files', () => {
    expect(() => new GraphCache(catalog, 1e9).get('broken')).toThrow(/Unknown graph/);
  });
});

describe('RouteService', () => {
  const task: SearchTask = {
    type: 'grid',
    grid: { width: 300, height: 300, diagonal: true },
    source: 0,
    target: 300 * 300 - 1,
    runs: [{ algorithm: 'dijkstra', options: { metric: 'length' } }],
  };

  it('answers "busy" when too many searches are waiting', async () => {
    const service = new RouteService(1, 30_000);
    const small: SearchTask = { ...task, grid: { width: 100, height: 100 }, target: 9999 };
    // One worker accepts 33 searches, running or waiting; far more are sent at once.
    const outcomes = await Promise.allSettled(Array.from({ length: 80 }, () => service.run(small)));
    const rejected = outcomes.filter((o) => o.status === 'rejected');
    expect(rejected.length).toBe(80 - 33);
    for (const { reason } of rejected) expect(reason).toMatchObject({ code: 'server_busy' });
    // The places are free again afterwards.
    await expect(service.run(small)).resolves.toHaveLength(1);
    await service.close();
  }, 30_000);

  it('stops a search that takes too long and keeps working', async () => {
    const hurried = new RouteService(1, 1);
    await expect(hurried.run(task)).rejects.toMatchObject({ code: 'search_timeout' });
    await hurried.close();

    const patient = new RouteService(1, 30_000);
    const [output] = await patient.run(task);
    expect(output!.result.found).toBe(true);
    await patient.close();
  }, 30_000);
});

describe('landmarks in the cache', () => {
  it('are computed for one graph at a time, so that searches keep their workers', async () => {
    let running = 0;
    let most = 0;
    let builds = 0;
    const cache = new GraphCache(catalog, 1e9, {
      preprocess: async (task) => {
        most = Math.max(most, ++running);
        builds++;
        await new Promise((resolve) => setTimeout(resolve, 20));
        const graph = parseGraph(task.buffer, { maxSpeed: task.maxSpeed });
        await buildLandmarks(graph, task.request);
        running--;
      },
    });
    await Promise.all([
      cache.landmarks('kopychyntsi', 'length'),
      cache.landmarks('kopychyntsi', 'length'),
      cache.landmarks('whole', 'length'),
      cache.landmarks('kopychyntsi', 'time'),
    ]);
    expect([builds, most]).toEqual([3, 1]);
  });
});

describe('search worker', () => {
  it('collects garbage when the road graph of its tasks changes', async () => {
    const { graph, buffer } = await loadSharedGraph(`${directory}/kopychyntsi.bin`);
    let collections = 0;
    const search = createSearch(() => collections++);
    const runs: SearchTask['runs'] = [{ algorithm: 'dijkstra', options: { metric: 'length' } }];
    const road = (graphKey: string): SearchTask => ({
      type: 'road',
      graphKey,
      buffer,
      maxSpeed: graph.maxSpeed,
      source: 0,
      target: 1,
      runs,
    });
    const grid: SearchTask = {
      type: 'grid',
      grid: { width: 2, height: 1 },
      source: 0,
      target: 1,
      runs,
    };
    const after = (task: SearchTask) => {
      expect(search(task)[0]!.result.found).toBe(true);
      return collections;
    };

    expect(after(road('a:1'))).toBe(0); // nothing held yet
    expect(after(road('a:1'))).toBe(0); // the same load
    expect(after(road('a:2'))).toBe(1); // the same graph, loaded anew
    expect(after(road('b:3'))).toBe(2);
    expect(after(grid)).toBe(3); // a grid releases the road graph too
    expect(after(grid)).toBe(3);
    expect(after(road('b:3'))).toBe(3);
  });
});

describe('geometry', () => {
  // The Python fixture: edge 3 -> 0 has one intermediate point, 0 <-> 1 is a two-way road.
  const fixture = () => loadGraph(`${REPO_ROOT}/data-pipeline/tests/fixtures/small.bin`);

  it('follows the road geometry along a path', async () => {
    const graph = await fixture();
    const points = pathCoordinates(graph, Int32Array.of(3, 0), Int32Array.of(4));
    expect(points).toHaveLength(3);
    expect([points[0], points[2]]).toEqual([
      [30, 50.01],
      [30, 50],
    ]);
    expect(points[1]![0]).toBeCloseTo(29.995, 5);
    expect(points[1]![1]).toBeCloseTo(50.005, 5);
    expect(pathCoordinates(graph, new Int32Array(0), new Int32Array(0))).toEqual([]);
  });

  it('draws a two-way road once only if both directions are the same', async () => {
    const graph = await fixture();
    expect(networkOf(graph, false).lines).toBeUndefined();
    // 0 <-> 1 have equal lengths: five edges make four roads.
    const { lines } = networkOf(graph, true);
    expect(lines!.starts.length - 1).toBe(4);
    expect(lines!.points.length / 2).toBe(lines!.starts.at(-1));
  });
});

describe('configuration', () => {
  it('has defaults and resolves the graph directory from the repository root', async () => {
    const config = readConfig({ DATABASE_URL: 'postgresql://x' });
    expect(config).toMatchObject({ port: 4000, routeWorkers: 2, maxTraceEvents: 200_000 });
    expect(config.graphCacheBytes).toBe(1024 * 1024 * 1024);
    const marker = await readFile(`${config.graphsDir}/.gitkeep`, 'utf8');
    expect(marker).toBe('');
    expect(config.graphsDir.startsWith(fileURLToPath(new URL('../../..', import.meta.url)))).toBe(
      true,
    );
  });

  it('rejects a missing database address', () => {
    expect(() => readConfig({})).toThrow(/DATABASE_URL/);
  });
});
