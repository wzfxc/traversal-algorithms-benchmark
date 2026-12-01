/** State of the map pages (/region and /compare) and its form in the query string. */
import {
  ALGORITHM_GRAPHS,
  algorithmIdSchema,
  MAX_COMPARED,
  metricSchema,
  NETWORK_LINE_KINDS,
  type AlgorithmId,
  type CompareRequest,
  type GraphKind,
  type Metric,
} from '@pathfinding/shared';

export type MapMode = 'region' | 'compare';
export type MapHeuristic = 'auto' | 'equirectangular' | 'zero';

export interface MapQuery {
  graphId: string;
  /** Vertex ids. */
  source: number | null;
  target: number | null;
  algorithms: AlgorithmId[];
  metric: Metric;
  heuristic: MapHeuristic;
  weight: number;
  showNetwork: boolean;
}

const HEURISTICS: readonly MapHeuristic[] = ['auto', 'equirectangular', 'zero'];

export const LIMITS: Readonly<Record<MapMode, { min: number; max: number }>> = {
  region: { min: 1, max: 1 },
  compare: { min: 2, max: MAX_COMPARED },
};

/** Graphs a page offers: /region the city and the oblasts, /compare every graph. */
export const offeredOn = (mode: MapMode, kind: GraphKind): boolean =>
  mode === 'compare' ? kind !== 'test' : kind === 'city' || kind === 'oblast';

export const canShowNetwork = (kind: GraphKind): boolean => NETWORK_LINE_KINDS.includes(kind);

export function defaultQuery(mode: MapMode): MapQuery {
  return {
    graphId: mode === 'region' ? 'kyiv-oblast' : 'kyiv',
    source: null,
    target: null,
    algorithms: mode === 'region' ? ['dijkstra'] : ['dijkstra', 'astar'],
    metric: 'length',
    heuristic: 'auto',
    weight: 1.5,
    showNetwork: false,
  };
}

/** The first click sets the start, the next one the goal, a further one starts over. */
export function pickPoint(query: MapQuery, vertex: number): Partial<MapQuery> {
  if (query.source === null || query.target !== null) return { source: vertex, target: null };
  return vertex === query.source ? {} : { target: vertex };
}

export function randomPair(nodes: number, random: () => number = Math.random) {
  const source = Math.floor(random() * nodes);
  // Chosen among the others, so that the two always differ.
  const target = (source + 1 + Math.floor(random() * (nodes - 1))) % nodes;
  return { source, target };
}

export function toggleAlgorithm(mode: MapMode, selected: AlgorithmId[], id: AlgorithmId) {
  const { min, max } = LIMITS[mode];
  if (max === 1) return [id];
  if (selected.includes(id)) {
    return selected.length > min ? selected.filter((other) => other !== id) : selected;
  }
  return selected.length < max ? [...selected, id] : selected;
}

export function toRequest(query: MapQuery & { source: number; target: number }): CompareRequest {
  return {
    graphId: query.graphId,
    source: query.source,
    target: query.target,
    runs: query.algorithms.map((algorithm) => ({
      algorithm,
      options: {
        metric: query.metric,
        heuristic: query.heuristic === 'auto' ? undefined : query.heuristic,
        weight: algorithm === 'wastar' ? query.weight : undefined,
        trace: 'sampled' as const,
      },
    })),
  };
}

export function encodeQuery(query: MapQuery): string {
  const params = new URLSearchParams({
    g: query.graphId,
    a: query.algorithms.join('.'),
    m: query.metric,
    he: query.heuristic,
    ww: String(query.weight),
  });
  if (query.source !== null) params.set('s', String(query.source));
  if (query.target !== null) params.set('t', String(query.target));
  if (query.showNetwork) params.set('net', '1');
  return params.toString();
}

/** Anything missing or invalid falls back to the default of the page. */
export function decodeQuery(search: string, mode: MapMode): MapQuery {
  const params = new URLSearchParams(search);
  const fallback = defaultQuery(mode);
  const vertex = (key: string) => {
    const text = params.get(key);
    const value = Number(text);
    return text !== null && text !== '' && Number.isInteger(value) && value >= 0 ? value : null;
  };

  const graphId = params.get('g') ?? '';
  const { min, max } = LIMITS[mode];
  const algorithms = [
    ...new Set(
      (params.get('a') ?? '')
        .split('.')
        .filter(
          (id): id is AlgorithmId =>
            algorithmIdSchema.safeParse(id).success &&
            ALGORITHM_GRAPHS[id as AlgorithmId].includes('road'),
        ),
    ),
  ].slice(0, max);
  const heuristic = params.get('he') as MapHeuristic;
  const weight = Number(params.get('ww') ?? NaN);
  return {
    graphId: /^[a-z0-9-]{1,64}$/.test(graphId) ? graphId : fallback.graphId,
    source: vertex('s'),
    target: vertex('t'),
    algorithms: algorithms.length >= min ? algorithms : fallback.algorithms,
    metric: metricSchema.catch('length').parse(params.get('m')),
    heuristic: HEURISTICS.includes(heuristic) ? heuristic : fallback.heuristic,
    weight: Number.isFinite(weight) ? Math.max(1, Math.min(weight, 3)) : fallback.weight,
    showNetwork: params.get('net') === '1',
  };
}
