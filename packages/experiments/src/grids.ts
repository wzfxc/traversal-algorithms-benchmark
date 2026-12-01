/**
 * Grids as graphs of experiments (E8). A grid is named by what generates it, so that its name
 * is all a configuration needs:
 *
 *     grid-random-256x256-d20-s7   random obstacles on 20% of the cells, seed 7
 *     grid-maze-255x255-s7         a maze (recursive backtracker), seed 7
 *
 * Grids of experiments always have diagonal steps (JPS needs them) and uniform cells.
 */
import type { Graph } from '@pathfinding/graph';
import { createGrid, mazeWalls, randomWalls } from '@pathfinding/grid';
import { parseGridId } from '@pathfinding/shared';

import { randomPairs, type Pair } from './pairs';

export function buildGridGraph(id: string): Graph {
  const spec = parseGridId(id);
  if (!spec) throw new RangeError(`"${id}" is not the name of a grid`);
  const { width, height, seed } = spec;
  const walls =
    spec.type === 'random'
      ? randomWalls(width, height, spec.density / 100, seed)
      : mazeWalls(width, height, seed);
  return createGrid({ width, height, walls, diagonal: true });
}

/** The free cells of the largest connected region of a grid. */
export function largestRegion(graph: Graph): Int32Array {
  const { n, offsets, targets } = graph;
  const { blocked } = graph.planar!.cells!;
  const seen = new Uint8Array(n);
  const queue = new Int32Array(n);
  let best = new Int32Array(0);
  for (let start = 0; start < n; start++) {
    if (seen[start] || blocked[start]) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    seen[start] = 1;
    while (head < tail) {
      const v = queue[head++]!;
      for (let e = offsets[v]!; e < offsets[v + 1]!; e++) {
        const u = targets[e]!;
        if (!seen[u]) {
          seen[u] = 1;
          queue[tail++] = u;
        }
      }
    }
    if (tail > best.length) best = queue.slice(0, tail);
  }
  return best;
}

/**
 * Random pairs of cells that a path connects: both from the largest region. Pairs in walls or in
 * different regions would only measure how fast a region is exhausted.
 */
export function gridPairs(graph: Graph, count: number, random: () => number): Pair[] {
  const region = largestRegion(graph);
  return randomPairs(region.length, count, random).map(({ seq, source, target }) => ({
    seq,
    source: region[source]!,
    target: region[target]!,
  }));
}
