/** Wall layouts for grids; the same seed always gives the same layout. */
import { mulberry32 } from '@pathfinding/shared';

/** Every cell is a wall with probability `density`. */
export function randomWalls(
  width: number,
  height: number,
  density: number,
  seed: number,
): Uint8Array {
  const random = mulberry32(seed);
  return Uint8Array.from({ length: width * height }, () => (random() < density ? 1 : 0));
}

/**
 * Maze by the recursive backtracker, run with an explicit stack. Rooms are the cells with even
 * row and column; carving a passage opens the cell between two rooms. The result is a perfect
 * maze: exactly one path joins any two free cells.
 */
export function mazeWalls(width: number, height: number, seed: number): Uint8Array {
  const random = mulberry32(seed);
  const walls = new Uint8Array(width * height).fill(1);
  walls[0] = 0;
  const stack = [0];

  while (stack.length > 0) {
    const cell = stack[stack.length - 1]!;
    const row = Math.floor(cell / width);
    const col = cell % width;
    const unvisited = (
      [
        [row - 2, col],
        [row + 2, col],
        [row, col - 2],
        [row, col + 2],
      ] as const
    ).filter(([y, x]) => y >= 0 && y < height && x >= 0 && x < width && walls[y * width + x] === 1);

    if (unvisited.length === 0) {
      stack.pop();
      continue;
    }
    const [y, x] = unvisited[Math.floor(random() * unvisited.length)]!;
    walls[((row + y) / 2) * width + (col + x) / 2] = 0;
    walls[y * width + x] = 0;
    stack.push(y * width + x);
  }
  return walls;
}
