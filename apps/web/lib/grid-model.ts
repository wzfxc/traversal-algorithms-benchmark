/** The editable grid: pure functions, no React. */
import { mazeWalls, randomWalls } from '@pathfinding/grid';
import {
  MAX_GRID_SIDE,
  packBits,
  type AlgorithmId,
  type GridRouteRequest,
  type HeuristicKind,
} from '@pathfinding/shared';

export const MIN_SIDE = 2;
/** Cost multiplier of a "swamp" cell. */
export const SWAMP_WEIGHT = 5;

export type Tool = 'wall' | 'swamp' | 'erase';
export type HeuristicChoice =
  'auto' | Extract<HeuristicKind, 'manhattan' | 'octile' | 'euclidean' | 'zero'>;

/** How the current layout was generated; `null` once it was edited by hand. */
export type LayoutSource =
  { type: 'random'; density: number; seed: number } | { type: 'maze'; seed: number } | null;

export interface Grid {
  width: number;
  height: number;
  walls: Uint8Array;
  swamps: Uint8Array;
  start: number;
  goal: number;
  source: LayoutSource;
}

export const clampSide = (side: number): number =>
  Number.isFinite(side) ? Math.max(MIN_SIDE, Math.min(MAX_GRID_SIDE, Math.round(side))) : MIN_SIDE;

/** An empty field with start and goal a quarter in from the sides, on the middle row. */
export function emptyGrid(width: number, height: number): Grid {
  const row = Math.floor(height / 2) * width;
  const column = Math.floor(width / 4);
  return {
    width,
    height,
    walls: new Uint8Array(width * height),
    swamps: new Uint8Array(width * height),
    start: row + column,
    goal: row + width - 1 - column,
    source: null,
  };
}

/** Replace the layout by a generated one, keeping start and goal free. */
export function generate(grid: Grid, source: NonNullable<LayoutSource>): Grid {
  const { width, height } = grid;
  const walls =
    source.type === 'random'
      ? randomWalls(width, height, source.density, source.seed)
      : mazeWalls(width, height, source.seed);
  let { start, goal } = grid;
  if (source.type === 'maze') {
    // Rooms of the maze (even row and column) are connected; opposite corners are far apart.
    start = 0;
    goal = (height - 1 - ((height - 1) % 2)) * width + (width - 1 - ((width - 1) % 2));
    // A field of 2 x 2 has a single room: the goal goes next to it.
    if (goal === start) goal = 1;
  }
  walls[start] = 0;
  walls[goal] = 0;
  return { ...grid, walls, swamps: new Uint8Array(width * height), start, goal, source };
}

/** Paint cells with a tool; start and goal are never covered. */
export function paint(grid: Grid, cells: readonly number[], tool: Tool): Grid {
  const walls = grid.walls.slice();
  const swamps = grid.swamps.slice();
  let changed = false;
  for (const cell of cells) {
    if (cell === grid.start || cell === grid.goal) continue;
    const wall = tool === 'wall' ? 1 : 0;
    const swamp = tool === 'swamp' ? 1 : 0;
    if (walls[cell] !== wall || swamps[cell] !== swamp) changed = true;
    walls[cell] = wall;
    swamps[cell] = swamp;
  }
  return changed ? { ...grid, walls, swamps, source: null } : grid;
}

/** Move the start or the goal; the new cell is cleared. */
export function moveEndpoint(grid: Grid, which: 'start' | 'goal', cell: number): Grid {
  const other = which === 'start' ? grid.goal : grid.start;
  if (cell === other || cell === grid[which]) return grid;
  const walls = grid.walls.slice();
  const swamps = grid.swamps.slice();
  const cleared = walls[cell] !== 0 || swamps[cell] !== 0;
  walls[cell] = 0;
  swamps[cell] = 0;
  return { ...grid, walls, swamps, [which]: cell, source: cleared ? null : grid.source };
}

/** Cells on the straight line between two cells (Bresenham), so that fast strokes have no gaps. */
export function cellsBetween(width: number, from: number, to: number): number[] {
  let x = from % width;
  let y = Math.floor(from / width);
  const x1 = to % width;
  const y1 = Math.floor(to / width);
  const dx = Math.abs(x1 - x);
  const dy = -Math.abs(y1 - y);
  const sx = x < x1 ? 1 : -1;
  const sy = y < y1 ? 1 : -1;
  let error = dx + dy;
  const cells = [];
  for (;;) {
    cells.push(y * width + x);
    if (x === x1 && y === y1) return cells;
    const doubled = 2 * error;
    if (doubled >= dy) {
      error += dy;
      x += sx;
    }
    if (doubled <= dx) {
      error += dx;
      y += sy;
    }
  }
}

export interface SearchSettings {
  diagonal: boolean;
  heuristic: HeuristicChoice;
  weight: number;
}

/** JPS needs diagonal steps and equal costs; the others run on any grid. */
export const isSupported = (id: AlgorithmId, grid: Grid, diagonal: boolean): boolean =>
  id !== 'jps' || (diagonal && !grid.swamps.some(Boolean));

function base64(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(text);
}

export function toRequest(
  grid: Grid,
  algorithm: AlgorithmId,
  { diagonal, heuristic, weight }: SearchSettings,
): GridRouteRequest {
  const weights = grid.swamps.some(Boolean)
    ? base64(Uint8Array.from(grid.swamps, (swamp) => (swamp ? SWAMP_WEIGHT : 1)))
    : undefined;
  return {
    width: grid.width,
    height: grid.height,
    walls: base64(packBits(grid.walls)),
    weights,
    start: grid.start,
    goal: grid.goal,
    diagonal,
    algorithm,
    options: {
      heuristic: heuristic === 'auto' ? undefined : heuristic,
      weight: algorithm === 'wastar' ? weight : undefined,
      trace: 'sampled',
    },
  };
}
