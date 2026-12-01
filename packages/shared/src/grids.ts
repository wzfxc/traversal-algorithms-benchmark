/** The names of the grids that experiments generate (see packages/experiments/src/grids.ts). */

export const MAX_EXPERIMENT_GRID_SIDE = 1024;

export type GridName =
  | { type: 'random'; width: number; height: number; density: number; seed: number }
  | { type: 'maze'; width: number; height: number; seed: number };

const RANDOM = /^grid-random-(\d{1,4})x(\d{1,4})-d(\d{1,2})-s(\d{1,9})$/;
const MAZE = /^grid-maze-(\d{1,4})x(\d{1,4})-s(\d{1,9})$/;

/** `density` is a percentage of walls. `undefined` if the text names no grid. */
export function parseGridId(id: string): GridName | undefined {
  const random = RANDOM.exec(id);
  const match = random ?? MAZE.exec(id);
  if (!match) return undefined;
  const numbers = match.slice(1).map(Number);
  const [width, height] = numbers as [number, number];
  const side = (n: number) => n >= 2 && n <= MAX_EXPERIMENT_GRID_SIDE;
  if (!side(width) || !side(height)) return undefined;
  if (!random) return { type: 'maze', width, height, seed: numbers[2]! };
  const density = numbers[2]!;
  return density <= 90 ? { type: 'random', width, height, density, seed: numbers[3]! } : undefined;
}

export const isGridId = (id: string): boolean => parseGridId(id) !== undefined;
