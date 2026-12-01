/** Types of a path search, shared by the algorithms, the API and the frontend. */

/** Which edge weight a search minimizes. */
export type Metric = 'length' | 'time';

/** Grows with the optional Contraction Hierarchies. */
export const ALGORITHM_IDS = [
  'bfs',
  'dfs',
  'dijkstra',
  'greedy',
  'astar',
  'wastar',
  'bidijkstra',
  'biastar',
  'alt',
  'jps',
] as const;
export type AlgorithmId = (typeof ALGORITHM_IDS)[number];

/** Where the application offers each algorithm. */
export const ALGORITHM_GRAPHS: Readonly<Record<AlgorithmId, readonly ('grid' | 'road')[]>> = {
  bfs: ['grid', 'road'],
  dfs: ['grid', 'road'],
  dijkstra: ['grid', 'road'],
  greedy: ['grid', 'road'],
  astar: ['grid', 'road'],
  wastar: ['grid', 'road'],
  bidijkstra: ['grid', 'road'],
  biastar: ['grid', 'road'],
  alt: ['road'],
  jps: ['grid'],
};

export const algorithmsFor = (graph: 'grid' | 'road'): AlgorithmId[] =>
  ALGORITHM_IDS.filter((id) => ALGORITHM_GRAPHS[id].includes(graph));

export const LANDMARK_STRATEGIES = ['farthest', 'avoid'] as const;
export type LandmarkStrategy = (typeof LANDMARK_STRATEGIES)[number];
export const DEFAULT_LANDMARKS = 16;

/** Preprocessed distances of ALT for one graph and metric. */
export interface Landmarks {
  metric: Metric;
  /** The landmark vertices; their number is `k`. */
  ids: Int32Array;
  /** `from[v * k + i]` is the distance from landmark `i` to vertex `v`. */
  from: Float64Array;
  /** `to[v * k + i]` is the distance from vertex `v` to landmark `i`. */
  to: Float64Array;
}

/** `haversine` and `equirectangular` are for maps; `manhattan`, `octile`, `euclidean` for grids. */
export type HeuristicKind =
  'haversine' | 'equirectangular' | 'manhattan' | 'octile' | 'euclidean' | 'zero';

export type TraceMode = 'none' | 'full' | 'sampled';

export interface SearchOptions {
  metric: Metric;
  /** For greedy, A* and weighted A*. The default depends on the graph. */
  heuristic?: HeuristicKind;
  /** Heuristic multiplier of weighted A*, at least 1. */
  weight?: number;
  /** Default `none`. */
  trace?: TraceMode;
  /** Largest number of events of a `sampled` trace. Default 200 000. */
  maxTraceEvents?: number;
  /** Stop after expanding this many vertices. */
  maxExpanded?: number;
  /** Preprocessed data, required by ALT; its metric must be the one searched. */
  landmarks?: Landmarks;
}

export interface SearchStats {
  /** Vertices taken from the frontier and processed: the machine-independent measure of work. */
  expanded: number;
  /** Edges examined. */
  relaxed: number;
  /**
   * Cells looked at, to compare Jump Point Search with the others: for JPS every cell its jumps
   * step on, for all other algorithms the same as `relaxed`.
   */
  scanned: number;
  /** Insertions into the queue, stack or heap. */
  pushes: number;
  /** Removals from it, including outdated heap entries. */
  pops: number;
  /** Largest size of the queue, stack or heap. */
  maxFrontier: number;
  timeMs: number;
  /** Vertices on the found path. */
  pathNodes: number;
  /** The search stopped because of `maxExpanded`. */
  limitReached: boolean;
}

/** Event types of a trace. Types 2 and 3 appear with bidirectional searches. */
export const TRACE_EVENT = {
  frontier: 0,
  expanded: 1,
  expandedBackward: 2,
  meeting: 3,
} as const;

export interface Trace {
  /** Triples `[type, node, prev]`; `prev` is -1 for the source. */
  events: Int32Array;
  /** Events that happened; more than `events.length / 3` if the trace is sampled. */
  totalEvents: number;
  /** Every `stride`-th event was kept. */
  stride: number;
}

export interface SearchResult {
  found: boolean;
  /** Vertices from source to target; empty if not found. */
  path: Int32Array;
  /** Edges between consecutive path vertices, to know which of parallel edges were used. */
  pathEdges: Int32Array;
  /** Sum of the weights of the chosen metric along the path; `Infinity` if not found. */
  cost: number;
  pathLengthMeters: number;
  pathTimeSeconds: number;
  stats: SearchStats;
  trace?: Trace;
}
