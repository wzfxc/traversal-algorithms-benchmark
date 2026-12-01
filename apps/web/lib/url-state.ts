/**
 * The grid page in the query string, so that a particular example can be saved as a link.
 * A generated layout is stored by its generator and seed; a hand-drawn one cell by cell, unless
 * it is too large for a link.
 */
import {
  ALGORITHM_GRAPHS,
  algorithmIdSchema,
  MAX_COMPARED,
  packBits,
  unpackBits,
  type AlgorithmId,
} from '@pathfinding/shared';

import {
  clampSide,
  emptyGrid,
  generate,
  type Grid,
  type HeuristicChoice,
  type LayoutSource,
  type SearchSettings,
} from './grid-model';

/** Longest encoded layer of cells put into a link. */
const MAX_LAYER_LENGTH = 4000;
const HEURISTICS: readonly HeuristicChoice[] = ['auto', 'manhattan', 'octile', 'euclidean', 'zero'];

export interface PageState {
  grid: Grid;
  settings: SearchSettings;
  algorithms: AlgorithmId[];
}

const toBase64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');

const fromBase64Url = (text: string) =>
  Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));

function encodeSource(source: NonNullable<LayoutSource>): string {
  return source.type === 'random'
    ? `random:${source.density}:${source.seed}`
    : `maze:${source.seed}`;
}

function decodeSource(text: string): LayoutSource {
  const [type, ...rest] = text.split(':');
  const numbers = rest.map(Number);
  if (!numbers.every(Number.isFinite)) return null;
  if (type === 'maze' && numbers.length === 1) return { type, seed: numbers[0]! };
  if (type === 'random' && numbers.length === 2) {
    return { type, density: Math.max(0, Math.min(numbers[0]!, 0.9)), seed: numbers[1]! };
  }
  return null;
}

export function encodeState({ grid, settings, algorithms }: PageState): {
  query: string;
  /** Part of the drawing did not fit. */
  truncated: boolean;
} {
  const params = new URLSearchParams({
    w: String(grid.width),
    h: String(grid.height),
    s: String(grid.start),
    g: String(grid.goal),
    a: algorithms.join('.'),
    d: settings.diagonal ? '1' : '0',
    he: settings.heuristic,
    ww: String(settings.weight),
  });
  let truncated = false;
  if (grid.source) {
    params.set('gen', encodeSource(grid.source));
  } else {
    for (const [key, layer] of [
      ['walls', grid.walls],
      ['swamp', grid.swamps],
    ] as const) {
      if (!layer.some(Boolean)) continue;
      // The size is checked first: encoding a huge layer is pointless.
      if (Math.ceil(layer.length / 6) > MAX_LAYER_LENGTH) truncated = true;
      else params.set(key, toBase64Url(packBits(layer)));
    }
  }
  return { query: params.toString(), truncated };
}

/** Anything missing or invalid falls back to the given default. */
export function decodeState(query: string, fallback: PageState): PageState {
  const params = new URLSearchParams(query);
  const number = (key: string, otherwise: number) => {
    const value = Number(params.get(key) ?? NaN);
    return Number.isFinite(value) ? value : otherwise;
  };

  let grid = emptyGrid(
    clampSide(number('w', fallback.grid.width)),
    clampSide(number('h', fallback.grid.height)),
  );
  const size = grid.width * grid.height;
  const cell = (key: string, otherwise: number) => {
    const value = number(key, otherwise);
    return Number.isInteger(value) && value >= 0 && value < size ? value : otherwise;
  };

  const source = decodeSource(params.get('gen') ?? '');
  if (source) grid = generate(grid, source);
  const start = cell('s', grid.start);
  const goal = cell('g', grid.goal);
  if (start !== goal) grid = { ...grid, start, goal };

  if (!source) {
    for (const [key, field] of [
      ['walls', 'walls'],
      ['swamp', 'swamps'],
    ] as const) {
      const text = params.get(key);
      if (!text) continue;
      try {
        grid = { ...grid, [field]: unpackBits(fromBase64Url(text), size) };
      } catch {
        // A damaged link still opens, just without this layer.
      }
    }
  }
  for (const endpoint of [grid.start, grid.goal]) {
    grid.walls[endpoint] = 0;
    grid.swamps[endpoint] = 0;
  }

  const algorithms = (params.get('a') ?? '')
    .split('.')
    .filter(
      (id): id is AlgorithmId =>
        algorithmIdSchema.safeParse(id).success &&
        ALGORITHM_GRAPHS[id as AlgorithmId].includes('grid'),
    );
  const heuristic = params.get('he') as HeuristicChoice;
  const diagonal = params.get('d');
  return {
    grid,
    settings: {
      diagonal: diagonal === null ? fallback.settings.diagonal : diagonal === '1',
      heuristic: HEURISTICS.includes(heuristic) ? heuristic : fallback.settings.heuristic,
      weight: Math.max(1, Math.min(number('ww', fallback.settings.weight), 3)),
    },
    algorithms: algorithms.length
      ? [...new Set(algorithms)].slice(0, MAX_COMPARED)
      : fallback.algorithms,
  };
}
