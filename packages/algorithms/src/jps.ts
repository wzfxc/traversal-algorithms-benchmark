/**
 * Jump Point Search on a uniform grid with diagonal steps that do not cut wall corners (the
 * movement of `@pathfinding/grid`).
 */
import { float32NotBelow, type Graph } from '@pathfinding/graph';
import { TRACE_EVENT } from '@pathfinding/shared';

import { createHeuristic } from './heuristics';
import { assembleResult, startQuery, type PathfindingAlgorithm } from './query';

/** JPS needs a grid with diagonal steps and no differences in the cost of cells. */
export function fitsJps(graph: Pick<Graph, 'planar'>): boolean {
  return Boolean(graph.planar?.diagonal && graph.planar.cells?.uniform);
}

/**
 * Jump Point Search.
 *
 * Idea: on a uniform grid very many paths between two cells have the same cost. JPS keeps one
 * of them: from an expanded cell it walks straight in each promising direction and puts into the
 * queue only the "jump points", where the path may have to turn because of a wall (and the
 * goal). The cells in between are never queued.
 * Straight jumps stop next to the end of a wall: a side cell is free although the one behind it
 * is not. Diagonal jumps stop where a straight jump along one of their two components finds
 * something. Since a diagonal step needs both neighbouring cells free, there are no forced
 * diagonal neighbours.
 * Complexity: as A*, O((n + m) log n) in the worst case, but the queue holds few cells; the
 * scanning of a jump is linear in its length.
 * Guarantees: optimal with a consistent heuristic on a uniform grid.
 * `expanded` counts jump points, so it is not comparable with the cells A* expands as a measure
 * of memory reads: compare times, or `scanned`, the cells the jumps stepped on (repeats
 * included). `relaxed` counts the jumps attempted.
 * Source: D. Harabor, A. Grastien, "Online graph pruning for pathfinding on grid maps", AAAI,
 * 2011; this movement rule: D. Harabor, A. Grastien, "The JPS pathfinding system", SoCS, 2012.
 */
export const jps: PathfindingAlgorithm = (graph, source, target, options, workspace) => {
  if (!fitsJps(graph)) {
    throw new RangeError('JPS needs a grid with diagonal steps and cells of equal cost');
  }
  const query = startQuery(graph, source, target, options, workspace);
  const { recorder, stats, maxExpanded } = query;
  const { dist, prev, seen, closed, heap, generation } = query.workspace;
  const { width, blocked } = graph.planar!.cells!;
  const height = graph.n / width;
  const h = createHeuristic(graph, target, options.metric, options.heuristic);
  // The weights of the graph, so that the sums here equal the sums over its edges. A grid has
  // no times of its own: its time weights equal its lengths.
  const DIAGONAL = float32NotBelow(Math.SQRT2);

  const free = (x: number, y: number) =>
    x >= 0 && x < width && y >= 0 && y < height && blocked[y * width + x] === 0;

  let scanned = 0;

  /** Walk straight from (x, y); the first jump point or -1 at a wall. */
  const straight = (x: number, y: number, dx: number, dy: number): number => {
    for (;;) {
      x += dx;
      y += dy;
      if (!free(x, y)) return -1;
      scanned++;
      const cell = y * width + x;
      if (cell === target) return cell;
      const forced = dx
        ? (free(x, y - 1) && !free(x - dx, y - 1)) || (free(x, y + 1) && !free(x - dx, y + 1))
        : (free(x - 1, y) && !free(x - 1, y - dy)) || (free(x + 1, y) && !free(x + 1, y - dy));
      if (forced) return cell;
    }
  };

  /** Walk diagonally from (x, y). */
  const diagonal = (x: number, y: number, dx: number, dy: number): number => {
    for (;;) {
      if (!free(x + dx, y) || !free(x, y + dy) || !free(x + dx, y + dy)) return -1;
      x += dx;
      y += dy;
      scanned++;
      const cell = y * width + x;
      if (cell === target || straight(x, y, dx, 0) >= 0 || straight(x, y, 0, dy) >= 0) {
        return cell;
      }
    }
  };

  /** Directions worth trying from a cell reached in direction (dx, dy). */
  const directions = new Int8Array(16);
  const prune = (x: number, y: number, dx: number, dy: number): number => {
    let n = 0;
    const add = (ax: number, ay: number) => {
      directions[n++] = ax;
      directions[n++] = ay;
    };
    if (dx === 0 && dy === 0) {
      for (let ay = -1; ay <= 1; ay++) {
        for (let ax = -1; ax <= 1; ax++) if (ax || ay) add(ax, ay);
      }
    } else if (dx && dy) {
      add(dx, 0);
      add(0, dy);
      add(dx, dy);
    } else if (dx) {
      add(dx, 0);
      for (const side of [-1, 1]) {
        if (free(x, y + side)) {
          add(0, side);
          add(dx, side);
        }
      }
    } else {
      add(0, dy);
      for (const side of [-1, 1]) {
        if (free(x + side, y)) {
          add(side, 0);
          add(side, dy);
        }
      }
    }
    return n;
  };

  let expanded = 0;
  let relaxed = 0;
  let pushes = 1;
  let pops = 0;
  let maxFrontier = 1;
  let found = false;

  dist[source] = 0;
  prev[source] = -1;
  seen[source] = generation;
  heap.push(h(source), source);
  recorder?.record(TRACE_EVENT.frontier, source, -1);

  while (heap.size > 0) {
    const v = heap.pop();
    pops++;
    if (closed[v] === generation) continue;
    if (expanded >= maxExpanded) {
      stats.limitReached = true;
      break;
    }
    closed[v] = generation;
    expanded++;
    recorder?.record(TRACE_EVENT.expanded, v, prev[v]!);
    if (v === target) {
      found = true;
      break;
    }

    const x = v % width;
    const y = (v - x) / width;
    const parent = prev[v]!;
    const px = parent < 0 ? x : parent % width;
    const py = parent < 0 ? y : (parent - px) / width;
    // A wall has no edges: nothing leads out of a source placed on one.
    const count = blocked[v] ? 0 : prune(x, y, Math.sign(x - px), Math.sign(y - py));
    for (let i = 0; i < count; i += 2) {
      const dx = directions[i]!;
      const dy = directions[i + 1]!;
      relaxed++;
      const u = dx && dy ? diagonal(x, y, dx, dy) : straight(x, y, dx, dy);
      if (u < 0 || closed[u] === generation) continue;
      const steps = Math.max(Math.abs((u % width) - x), Math.abs(Math.floor(u / width) - y));
      const candidate = dist[v]! + steps * (dx && dy ? DIAGONAL : 1);
      if (seen[u] === generation && candidate >= dist[u]!) continue;
      seen[u] = generation;
      dist[u] = candidate;
      prev[u] = v;
      heap.push(candidate + h(u), u);
      pushes++;
      if (heap.size > maxFrontier) maxFrontier = heap.size;
      recorder?.record(TRACE_EVENT.frontier, u, v);
    }
  }

  stats.expanded = expanded;
  stats.relaxed = relaxed;
  stats.scanned = scanned;
  stats.pushes = pushes;
  stats.pops = pops;
  stats.maxFrontier = maxFrontier;

  // The path visits every cell between consecutive jump points.
  const cells: number[] = [];
  const edges: number[] = [];
  if (found) {
    for (let v = target; v !== source;) {
      const parent = prev[v]!;
      const dx = Math.sign((parent % width) - (v % width));
      const dy = Math.sign(Math.floor(parent / width) - Math.floor(v / width));
      for (let cell = v; cell !== parent; cell += dy * width + dx) cells.push(cell);
      v = parent;
    }
    cells.push(source);
    cells.reverse();
    for (let i = 1; i < cells.length; i++) {
      let e = graph.offsets[cells[i - 1]!]!;
      while (graph.targets[e] !== cells[i]) e++;
      edges.push(e);
    }
  }
  return assembleResult(
    graph,
    options,
    query,
    found,
    Int32Array.from(cells),
    Int32Array.from(edges),
  );
};
