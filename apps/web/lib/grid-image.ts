/**
 * Pixels of a grid, one per cell. The canvas scales this image up, which stays fast even for
 * 300 × 300 cells in four synchronized views.
 */
import type { Grid } from './grid-model';
import { CELL } from './playback';

type Rgb = readonly [number, number, number];

export interface GridColors {
  empty: Rgb;
  wall: Rgb;
  swamp: Rgb;
}

export const LIGHT: GridColors = {
  empty: [248, 248, 248],
  wall: [55, 55, 60],
  swamp: [196, 178, 128],
};
export const DARK: GridColors = {
  empty: [38, 38, 42],
  wall: [190, 190, 196],
  swamp: [110, 96, 58],
};

export const PATH_COLOR: Rgb = [250, 204, 21];

/** The shade of the search that comes from the goal. */
export const darker = ([r, g, b]: Rgb): [number, number, number] => [
  Math.round(r * 0.5),
  Math.round(g * 0.5),
  Math.round(b * 0.5),
];

export function hexToRgb(hex: string): Rgb {
  const value = Number.parseInt(hex.slice(1), 16);
  return [value >> 16, (value >> 8) & 255, value & 255];
}

export interface Overlay {
  /** Cell states of the trace. */
  cells: Uint8Array;
  /** Color of the algorithm. */
  color: Rgb;
  /** Shown once the animation has reached its end. */
  path?: ArrayLike<number>;
}

/** Fill `pixels` (RGBA, `width * height * 4` bytes). */
export function paintGrid(
  pixels: Uint8ClampedArray,
  grid: Grid,
  colors: GridColors,
  overlay?: Overlay,
): void {
  const mix = (base: Rgb, top: Rgb, share: number, i: number) => {
    pixels[i] = base[0] + (top[0] - base[0]) * share;
    pixels[i + 1] = base[1] + (top[1] - base[1]) * share;
    pixels[i + 2] = base[2] + (top[2] - base[2]) * share;
    pixels[i + 3] = 255;
  };
  const size = grid.width * grid.height;
  for (let cell = 0; cell < size; cell++) {
    const base = grid.walls[cell] ? colors.wall : grid.swamps[cell] ? colors.swamp : colors.empty;
    const state = overlay?.cells[cell] ?? CELL.untouched;
    // Expanded cells are strongly tinted, the frontier faintly; swamps stay visible through both.
    const backward = state === CELL.expandedBackward;
    const share = state === CELL.expanded || backward ? 0.65 : state === CELL.frontier ? 0.3 : 0;
    const tint = overlay?.color ?? base;
    mix(base, backward ? darker(tint) : tint, share, 4 * cell);
  }
  for (let i = 0; i < (overlay?.path?.length ?? 0); i++) {
    mix(PATH_COLOR, PATH_COLOR, 1, 4 * overlay!.path![i]!);
  }
}
