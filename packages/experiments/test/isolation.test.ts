import { dijkstra, preprocessLandmarks, encodeLandmarks } from '@pathfinding/algorithms';
import { loadSharedGraph } from '@pathfinding/graph/node';
import { ISOLATIONS } from '@pathfinding/shared';
import { fileURLToPath } from 'node:url';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildGridGraph, gridPairs, isolatedMeasurer, randomFor } from '../src';

const path = fileURLToPath(new URL('../../../data/graphs/kopychyntsi.bin', import.meta.url));
const options = { metric: 'length' as const, trace: 'none' as const };

let directory: string;
let landmarksPath: string;
let landmarksBuffer: SharedArrayBuffer;

beforeAll(async () => {
  const { graph } = await loadSharedGraph(path);
  const encoded = encodeLandmarks({
    landmarks: preprocessLandmarks(graph, { metric: 'length', count: 4 }),
    n: graph.n,
    strategy: 'avoid',
    seed: 42,
    preprocessingMs: 1,
    graphSha256: '',
  });
  directory = await mkdtemp(join(tmpdir(), 'pathfinding-isolate-'));
  landmarksPath = join(directory, 'l.alt');
  await writeFile(landmarksPath, new Uint8Array(encoded));
  landmarksBuffer = new SharedArrayBuffer(encoded.byteLength);
  new Uint8Array(landmarksBuffer).set(new Uint8Array(encoded));
});

afterAll(() => rm(directory, { recursive: true, force: true }));

describe.each(ISOLATIONS)('a variant isolated in a %s', (mode) => {
  it('measures like the caller would, with its own landmarks', async () => {
    const { graph, buffer } = await loadSharedGraph(path);
    const measurer = await isolatedMeasurer(mode, {
      algorithm: 'alt',
      options,
      repeats: 3,
      graph: { type: 'file', path, buffer },
      landmarks: { path: landmarksPath, buffer: landmarksBuffer },
    });
    try {
      await measurer.warmUp([{ source: 0, target: 5 }]);
      await measurer.collect();
      const measured = await measurer.measure({ source: 0, target: graph.n - 1 });
      const reference = dijkstra(graph, 0, graph.n - 1, options);
      expect(measured.samples).toHaveLength(3);
      expect(measured.found).toBe(true);
      expect(measured.cost).toBeCloseTo(reference.cost, 6);
      expect(measured.scanned).toBe(measured.relaxed);
      expect(measured.expanded).toBeLessThanOrEqual(reference.stats.expanded);
    } finally {
      await measurer.close();
    }
  }, 30_000);

  it('generates its grid, keeps Infinity and passes errors on', async () => {
    const id = 'grid-random-20x20-d30-s3';
    const measurer = await isolatedMeasurer(mode, {
      algorithm: 'jps',
      options: { ...options, heuristic: 'octile' },
      repeats: 1,
      graph: { type: 'grid', id },
    });
    try {
      const grid = buildGridGraph(id);
      const [pair] = gridPairs(grid, 1, randomFor(1, 'pairs'));
      const measured = await measurer.measure(pair!);
      expect(measured.cost).toBeCloseTo(
        dijkstra(grid, pair!.source, pair!.target, options).cost,
        6,
      );
      expect(measured.scanned).toBeGreaterThan(measured.expanded);
      const wall = grid.planar!.cells!.blocked.indexOf(1);
      expect((await measurer.measure({ source: wall, target: pair!.target })).cost).toBe(Infinity);
      await expect(measurer.measure({ source: -1, target: 0 })).rejects.toThrow('Unknown vertex');
      // The isolate lives on after an error.
      expect((await measurer.measure(pair!)).found).toBe(true);
    } finally {
      await measurer.close();
    }
  }, 30_000);

  it('reports an isolate that cannot start', async () => {
    await expect(
      isolatedMeasurer(mode, {
        algorithm: 'astar',
        options,
        repeats: 1,
        graph: { type: 'file', path: join(directory, 'missing.bin') },
      }),
    ).rejects.toThrow();
  }, 30_000);
});
