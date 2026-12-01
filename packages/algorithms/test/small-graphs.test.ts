import type { AlgorithmId, SearchOptions } from '@pathfinding/shared';
import { describe, expect, it } from 'vitest';

import { ALGORITHMS, preprocessLandmarks, SearchWorkspace } from '../src';
import { graph } from './helpers';

/** JPS works on grids only; it has tests of its own. */
const ids = (Object.keys(ALGORITHMS) as AlgorithmId[]).filter((id) => id !== 'jps');
/** The hand-made graphs have no meaningful coordinates, so the heuristic is zero. */
const options: SearchOptions = { metric: 'length', heuristic: 'zero' };
const run = (
  id: AlgorithmId,
  ...[g, source, target, given, workspace]: Parameters<(typeof ALGORITHMS)['bfs']['search']>
) => {
  const landmarks =
    id === 'alt' ? preprocessLandmarks(g, { metric: given.metric, count: 2 }) : undefined;
  return ALGORITHMS[id].search(g, source, target, { ...given, landmarks }, workspace);
};
const bidirectional = (id: AlgorithmId) => id === 'bidijkstra' || id === 'biastar';

describe.each(ids)('%s on small graphs', (id) => {
  it('handles source = target', () => {
    const result = run(id, graph(2, [[0, 1, 5]]), 0, 0, options);
    expect([result.found, [...result.path], result.cost]).toEqual([true, [0], 0]);
    // A bidirectional search sees at once that the two ends meet.
    expect(result.stats.expanded).toBe(bidirectional(id) ? 0 : 1);
  });

  it('follows a single edge', () => {
    const result = run(id, graph(2, [[0, 1, 5, 2]]), 0, 1, options);
    expect([...result.path]).toEqual([0, 1]);
    expect([result.cost, result.pathLengthMeters, result.pathTimeSeconds]).toEqual([5, 5, 2]);
  });

  it('reports an unreachable target, also against a one-way road', () => {
    const g = graph(4, [
      [0, 1, 1],
      [1, 0, 1],
      [2, 1, 1],
    ]);
    for (const target of [2, 3]) {
      const result = run(id, g, 0, target, options);
      expect(result.found).toBe(false);
      expect(result.path.length).toBe(0);
      expect(result.cost).toBe(Infinity);
      expect(result.stats.limitReached).toBe(false);
      // Both searches of a pair stop at what their own end cannot pass.
      if (!bidirectional(id) && id !== 'alt') expect(result.stats.expanded).toBe(2);
    }
  });

  it('terminates on zero-length cycles', () => {
    const g = graph(3, [
      [0, 1, 0],
      [1, 0, 0],
      [1, 2, 0],
    ]);
    expect(run(id, g, 0, 2, options).cost).toBe(0);
  });

  it('stops at maxExpanded', () => {
    const chain = graph(5, [
      [0, 1, 1],
      [1, 2, 1],
      [2, 3, 1],
      [3, 4, 1],
    ]);
    const limit = bidirectional(id) ? 2 : 3;
    const result = run(id, chain, 0, 4, { ...options, maxExpanded: limit });
    expect([result.found, result.stats.limitReached, result.stats.expanded]).toEqual([
      false,
      true,
      limit,
    ]);
    expect(run(id, chain, 0, 4, { ...options, maxExpanded: 5 }).found).toBe(true);
  });

  it('gives the same answers with a reused workspace', () => {
    const g = graph(4, [
      [0, 1, 1],
      [1, 2, 1],
      [2, 3, 1],
      [0, 3, 9],
      [3, 0, 1],
    ]);
    const workspace = new SearchWorkspace(g.n);
    for (const [source, target] of [
      [0, 3],
      [3, 2],
      [1, 0],
      [0, 3],
    ] as const) {
      const reused = run(id, g, source, target, options, workspace);
      const fresh = run(id, g, source, target, options);
      expect([...reused.path]).toEqual([...fresh.path]);
      expect(reused.stats.expanded).toBe(fresh.stats.expanded);
    }
  });

  it('rejects unknown vertices and a workspace that is too small', () => {
    const g = graph(2, [[0, 1, 1]]);
    expect(() => run(id, g, 0, 2, options)).toThrow(RangeError);
    expect(() => run(id, g, -1, 1, options)).toThrow(RangeError);
    expect(() => run(id, g, 0, 1, options, new SearchWorkspace(1))).toThrow(RangeError);
  });
});

describe('what each algorithm optimizes', () => {
  // Direct but long: 0 -> 3. Two short hops: 0 -> 1 -> 3 and 0 -> 2 -> 3, equally good.
  const g = graph(4, [
    [0, 3, 10, 1],
    [0, 1, 2, 5],
    [1, 3, 2, 5],
    [0, 2, 1, 5],
    [2, 3, 3, 5],
  ]);

  it('Dijkstra and A* find one of the equally short paths', () => {
    for (const id of ['dijkstra', 'astar'] as const) {
      const result = run(id, g, 0, 3, options);
      expect(result.cost).toBe(4);
      expect([
        [0, 1, 3],
        [0, 2, 3],
      ]).toContainEqual([...result.path]);
    }
  });

  it('they follow the chosen metric', () => {
    const result = run('dijkstra', g, 0, 3, { metric: 'time' });
    expect([[...result.path], result.cost, result.pathLengthMeters]).toEqual([[0, 3], 1, 10]);
  });

  it('BFS takes the path with the fewest edges', () => {
    expect([...run('bfs', g, 0, 3, options).path]).toEqual([0, 3]);
  });

  it('reports the parallel edge that was actually used', () => {
    const parallel = graph(2, [
      [0, 1, 10, 1],
      [0, 1, 3, 8],
    ]);
    const shortest = run('dijkstra', parallel, 0, 1, { metric: 'length' });
    expect([shortest.pathLengthMeters, shortest.pathTimeSeconds]).toEqual([3, 8]);
    const fastest = run('dijkstra', parallel, 0, 1, { metric: 'time' });
    expect([fastest.pathLengthMeters, fastest.pathTimeSeconds]).toEqual([10, 1]);
  });

  it('weighted A* rejects a weight below 1', () => {
    expect(() => run('wastar', g, 0, 3, { ...options, weight: 0.5 })).toThrow(RangeError);
  });
});
