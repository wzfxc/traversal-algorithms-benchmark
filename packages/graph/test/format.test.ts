import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { getWeights, GraphFormatError, haversine, parseGraph, type Graph } from '../src';
import { loadGraph } from '../src/node';

const repoFile = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url));

/** Written by data-pipeline/tests/make_fixture.py: the values below mirror it. */
const FIXTURE = repoFile('data-pipeline/tests/fixtures/small.bin');

describe('graph written by the Python pipeline', () => {
  it('has the expected topology and weights', async () => {
    const graph = await loadGraph(FIXTURE);

    expect([graph.n, graph.m]).toEqual([4, 5]);
    expect([...graph.lat]).toEqual([50, 50, 50.01, 50.01]);
    expect([...graph.lon]).toEqual([30, 30.01, 30.01, 30]);
    expect([...graph.offsets]).toEqual([0, 1, 3, 4, 5]);
    expect([...graph.targets]).toEqual([1, 0, 2, 3, 0]);
    expect([...getWeights(graph, 'length')]).toEqual([1000, 1000, 1200, 800, 1500]);
    expect([...getWeights(graph, 'time')]).toEqual([50, 100, 60, 40, 60]);
    expect(graph.maxSpeed).toBe(25);
    expect([...graph.reverse!.offsets]).toEqual([0, 2, 3, 4, 5]);
    expect([...graph.reverse!.sources]).toEqual([1, 3, 0, 1, 2]);
    expect([...graph.reverse!.edge]).toEqual([1, 4, 0, 2, 3]);
    expect([...graph.geometry!.offsets]).toEqual([0, 0, 0, 0, 0, 1]);
    expect(graph.geometry!.coords).toEqual(Float32Array.of(29.995, 50.005));
  });

  it('does not copy aligned input and copies misaligned input', () => {
    const file = new Uint8Array(readFileSync(FIXTURE));
    expect(parseGraph(file.buffer).targets.buffer).toBe(file.buffer);

    const shifted = new Uint8Array(file.length + 3);
    shifted.set(file, 3);
    expect([...parseGraph(shifted.subarray(3)).targets]).toEqual([1, 0, 2, 3, 0]);
  });

  it.each([
    ['a foreign file', (f: Uint8Array) => f.fill(0, 0, 4), /"PFG1" header is missing/],
    ['a short file', (f: Uint8Array) => f.subarray(0, 10), /"PFG1" header is missing/],
    ['another version', (f: Uint8Array) => f.fill(9, 4, 5), /version 9, expected 1/],
    ['a truncated file', (f: Uint8Array) => f.slice(0, f.length - 16), /out of bounds/],
    ['a wrong edge count', (f: Uint8Array) => f.fill(4, 12, 13), /do not match the edge count/],
  ])('rejects %s', (_, damage, message) => {
    const damaged = damage(new Uint8Array(readFileSync(FIXTURE)));
    expect(() => parseGraph(damaged)).toThrow(GraphFormatError);
    expect(() => parseGraph(damaged)).toThrow(message);
  });
});

describe('committed test city (Kopychyntsi)', () => {
  const path = repoFile('data/graphs/kopychyntsi.bin');
  const meta = JSON.parse(readFileSync(path.replace(/\.bin$/, '.meta.json'), 'utf8')) as {
    nodes: number;
    edges: number;
    max_speed_mps: number;
    file_sha256: string;
  };

  const reachable = (offsets: Int32Array, neighbours: Int32Array): number => {
    const seen = new Set([0]);
    for (const v of seen) {
      for (let e = offsets[v]!; e < offsets[v + 1]!; e++) seen.add(neighbours[e]!);
    }
    return seen.size;
  };

  it('matches its metadata', async () => {
    const graph = await loadGraph(path);
    expect(createHash('sha256').update(readFileSync(path)).digest('hex')).toBe(meta.file_sha256);
    expect([graph.n, graph.m]).toEqual([meta.nodes, meta.edges]);
    expect(graph.maxSpeed).toBeCloseTo(meta.max_speed_mps, 9);
  });

  it('is strongly connected', async () => {
    const { n, offsets, targets, reverse }: Graph = await loadGraph(path);
    expect(reachable(offsets, targets)).toBe(n);
    expect(reachable(reverse!.offsets, reverse!.sources)).toBe(n);
  });

  it('has no edge shorter than the straight line between its ends', async () => {
    const graph = await loadGraph(path);
    for (let v = 0; v < graph.n; v++) {
      for (let e = graph.offsets[v]!; e < graph.offsets[v + 1]!; e++) {
        const u = graph.targets[e]!;
        const straight = haversine(graph.lat[v]!, graph.lon[v]!, graph.lat[u]!, graph.lon[u]!);
        expect(graph.weights.length[e]).toBeGreaterThanOrEqual(straight - 1e-6);
      }
    }
  });
});
