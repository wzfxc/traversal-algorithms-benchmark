import { createGrid, randomWalls } from '../../grid/src';
import { TRACE_EVENT, type AlgorithmId } from '@pathfinding/shared';
import { describe, expect, it } from 'vitest';

import { ALGORITHMS, preprocessLandmarks, TraceRecorder } from '../src';

const grid = createGrid({ width: 30, height: 30, walls: randomWalls(30, 30, 0.2, 7) });
const source = 0;
const target = grid.n - 1;
// A uniform grid with diagonals, so that every algorithm runs on it.
const diagonal = createGrid({
  width: 30,
  height: 30,
  walls: randomWalls(30, 30, 0.2, 7),
  diagonal: true,
});
const ids = Object.keys(ALGORITHMS) as AlgorithmId[];
const isExpansion = (type?: number) =>
  type === TRACE_EVENT.expanded || type === TRACE_EVENT.expandedBackward;

const triples = (events: Int32Array) =>
  Array.from({ length: events.length / 3 }, (_, i) => [...events.subarray(3 * i, 3 * i + 3)]);

describe.each(ids)('trace of %s', (id) => {
  const { search } = ALGORITHMS[id];
  const g = id === 'jps' ? diagonal : grid;
  const landmarks = preprocessLandmarks(g, { metric: 'length', count: 3 });
  const options = { metric: 'length' as const, landmarks };
  const plain = search(g, source, target, options);
  const traced = search(g, source, target, { ...options, trace: 'full' });

  it('does not change the result', () => {
    expect(plain.trace).toBeUndefined();
    expect([...traced.path]).toEqual([...plain.path]);
    expect({ ...traced.stats, timeMs: 0 }).toEqual({ ...plain.stats, timeMs: 0 });
  });

  it('has one event per expansion and per insertion into the frontier', () => {
    const events = triples(traced.trace!.events);
    const of = (type: number) => events.filter((e) => e[0] === type).length;
    expect(events.filter((e) => isExpansion(e[0])).length).toBe(plain.stats.expanded);
    expect(of(TRACE_EVENT.frontier)).toBe(plain.stats.pushes);
    expect(traced.trace!.totalEvents).toBe(events.length);
    expect(events[0]).toEqual([TRACE_EVENT.frontier, source, -1]);
  });

  it('expands no vertex twice from one side', () => {
    for (const type of [TRACE_EVENT.expanded, TRACE_EVENT.expandedBackward]) {
      const nodes = triples(traced.trace!.events)
        .filter((e) => e[0] === type)
        .map((e) => e[1]);
      expect(new Set(nodes).size).toBe(nodes.length);
    }
  });

  it('names the previous vertex, which was expanded before', () => {
    const expanded = new Set<number>();
    for (const [type, node, prev] of triples(traced.trace!.events)) {
      if (prev !== -1) expect(expanded.has(prev!) || id === 'dfs').toBe(true);
      if (isExpansion(type)) expanded.add(node!);
    }
  });

  it('when sampled keeps every stride-th event within the limit', () => {
    for (const maxTraceEvents of [2, 7, 100]) {
      const sampled = search(g, source, target, {
        ...options,
        trace: 'sampled',
        maxTraceEvents,
      }).trace!;
      const full = triples(traced.trace!.events);
      expect(sampled.totalEvents).toBe(full.length);
      expect(sampled.events.length / 3).toBeLessThanOrEqual(maxTraceEvents);
      expect(triples(sampled.events)).toEqual(full.filter((_, i) => i % sampled.stride === 0));
    }
  });
});

describe('TraceRecorder', () => {
  it('stays uniform for any limit and length', () => {
    for (let limit = 2; limit <= 9; limit++) {
      for (let total = 0; total <= 60; total++) {
        const recorder = new TraceRecorder(limit);
        for (let i = 0; i < total; i++) recorder.record(0, i, -1);
        const { events, stride, totalEvents } = recorder.finish();
        const nodes = triples(events).map((e) => e[1]);
        const expected = Array.from({ length: total }, (_, i) => i).filter((i) => i % stride === 0);
        expect(nodes).toEqual(expected);
        expect(nodes.length).toBeLessThanOrEqual(limit);
        expect(totalEvents).toBe(total);
      }
    }
  });

  it('grows beyond its first buffer', () => {
    const recorder = new TraceRecorder();
    for (let i = 0; i < 5000; i++) recorder.record(1, i, i - 1);
    expect(recorder.finish().events.length).toBe(15000);
  });
});
