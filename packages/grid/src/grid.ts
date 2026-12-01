/**
 * A grid as a graph, so that the same algorithms run on grids and on roads.
 *
 * Cell (row, col) is vertex `row * width + col`; walls are vertices without edges. A step costs
 * its distance (1, or √2 diagonally) times the weight of the cell it enters. A diagonal step is
 * allowed only if both cells beside it are free, so paths do not cut wall corners.
 */
import { graphFromEdges, type EdgeInput, type Graph } from '@pathfinding/graph';

export interface GridDefinition {
  width: number;
  height: number;
  /** Non-zero means wall; row by row. */
  walls?: ArrayLike<number>;
  /** Cost multiplier of entering each cell, at least 1 ("swamp"); row by row. */
  weights?: ArrayLike<number>;
  diagonal?: boolean;
}

export const vertexOfCell = (width: number, row: number, col: number): number => row * width + col;

export const cellOfVertex = (width: number, vertex: number): { row: number; col: number } => ({
  row: Math.floor(vertex / width),
  col: vertex % width,
});

const STRAIGHT = [
  [-1, 0],
  [0, -1],
  [0, 1],
  [1, 0],
] as const;
const DIAGONAL = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
] as const;

export function createGrid(grid: GridDefinition): Graph {
  const { width, height, walls, weights, diagonal = false } = grid;
  if (!(Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0)) {
    throw new RangeError('Grid dimensions must be positive integers');
  }
  const size = width * height;
  for (const cells of [walls, weights]) {
    if (cells && cells.length !== size)
      throw new RangeError(`Expected ${size} cells, got ${cells.length}`);
  }

  const free = (row: number, col: number) =>
    row >= 0 && row < height && col >= 0 && col < width && !walls?.[row * width + col];
  const edges: EdgeInput[] = [];
  const lat = new Float64Array(size);
  const lon = new Float64Array(size);
  const blocked = new Uint8Array(size);
  let uniform = true;

  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const from = vertexOfCell(width, row, col);
      lat[from] = row;
      lon[from] = col;
      if (!free(row, col)) {
        blocked[from] = 1;
        continue;
      }
      if ((weights?.[from] ?? 1) !== 1) uniform = false;
      for (const [dy, dx] of diagonal ? [...STRAIGHT, ...DIAGONAL] : STRAIGHT) {
        if (!free(row + dy, col + dx)) continue;
        const step = dy && dx ? Math.SQRT2 : 1;
        if (dy && dx && !(free(row + dy, col) && free(row, col + dx))) continue;
        const to = vertexOfCell(width, row + dy, col + dx);
        const weight = weights?.[to] ?? 1;
        // A cheaper cell would break the grid heuristics, which assume a cost of 1 per step.
        if (!(weight >= 1)) throw new RangeError('Cell weights must be at least 1');
        edges.push({ from, to, length: step * weight });
      }
    }
  }
  return graphFromEdges({ lat, lon }, edges, { diagonal, cells: { width, blocked, uniform } });
}
