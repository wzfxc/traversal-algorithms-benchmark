import { describe, expect, it } from 'vitest';

import { cellOfVertex, createGrid, mazeWalls, randomWalls, vertexOfCell } from '../src';
import type { Graph } from '@pathfinding/graph';

const neighbours = (g: Graph, v: number) => [
  ...g.targets.subarray(g.offsets[v]!, g.offsets[v + 1]),
];
const lengths = (g: Graph, v: number) => [
  ...g.weights.length.subarray(g.offsets[v]!, g.offsets[v + 1]),
];

describe('createGrid', () => {
  it('maps cells to vertices and coordinates', () => {
    const g = createGrid({ width: 4, height: 3 });
    expect([g.n, vertexOfCell(4, 2, 1)]).toEqual([12, 9]);
    expect(g.planar).toMatchObject({ diagonal: false, cells: { width: 4, uniform: true } });
    expect(cellOfVertex(4, 9)).toEqual({ row: 2, col: 1 });
    expect([g.lat[9], g.lon[9]]).toEqual([2, 1]);
  });

  it('connects 4 or 8 neighbours', () => {
    const four = createGrid({ width: 3, height: 3 });
    expect(neighbours(four, 4)).toEqual([1, 3, 5, 7]);
    expect(neighbours(four, 0)).toEqual([1, 3]);
    const eight = createGrid({ width: 3, height: 3, diagonal: true });
    expect(neighbours(eight, 4)).toHaveLength(8);
    // Diagonals cost √2, rounded up so that the octile heuristic stays a lower bound.
    const diagonalStep = Math.max(...lengths(eight, 4));
    expect(diagonalStep).toBeGreaterThanOrEqual(Math.SQRT2);
    expect(diagonalStep).toBeCloseTo(Math.SQRT2, 6);
  });

  it('leaves walls without edges and does not cut their corners', () => {
    // . #
    // . .
    const g = createGrid({ width: 2, height: 2, walls: [0, 1, 0, 0], diagonal: true });
    expect(neighbours(g, 1)).toEqual([]);
    expect(neighbours(g, 0)).toEqual([2]);
    expect(neighbours(g, 3)).toEqual([2]);
  });

  it('charges the weight of the cell that is entered', () => {
    const g = createGrid({ width: 2, height: 1, weights: [1, 5] });
    expect([lengths(g, 0), lengths(g, 1)]).toEqual([[5], [1]]);
  });

  it('rejects invalid definitions', () => {
    expect(() => createGrid({ width: 0, height: 3 })).toThrow(RangeError);
    expect(() => createGrid({ width: 2, height: 2, walls: [0] })).toThrow(/Expected 4 cells/);
    expect(() => createGrid({ width: 2, height: 1, weights: [1, 0.5] })).toThrow(/at least 1/);
  });
});

describe('generators', () => {
  it('repeat a layout for the same seed', () => {
    expect(randomWalls(20, 20, 0.3, 1)).toEqual(randomWalls(20, 20, 0.3, 1));
    expect(randomWalls(20, 20, 0.3, 1)).not.toEqual(randomWalls(20, 20, 0.3, 2));
    expect(mazeWalls(21, 21, 1)).toEqual(mazeWalls(21, 21, 1));
  });

  it('follow the requested density', () => {
    const walls = randomWalls(200, 200, 0.3, 3);
    expect(walls.reduce((a, b) => a + b) / walls.length).toBeCloseTo(0.3, 1);
  });

  it.each([
    [21, 15],
    [20, 14],
    [1, 1],
  ])('carve a perfect %i x %i maze', (width, height) => {
    const walls = mazeWalls(width, height, 11);
    const g = createGrid({ width, height, walls });
    const open = walls.filter((w) => w === 0).length;
    const seen = new Set([0]);
    for (const v of seen) for (const u of neighbours(g, v)) seen.add(u);
    // Connected, and a tree: one undirected edge fewer than cells.
    expect(seen.size).toBe(open);
    expect(g.m / 2).toBe(open - 1);
    const rooms = Math.ceil(width / 2) * Math.ceil(height / 2);
    expect(open).toBe(2 * rooms - 1);
  });
});
