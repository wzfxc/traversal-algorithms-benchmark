/** Types of a path search, shared by the algorithms, the API and the frontend. */

/** Which edge weight a search minimizes. */
export type Metric = 'length' | 'time';

/** Grows with the algorithms of later stages (bidirectional, ALT, JPS, CH). */
export type AlgorithmId = 'bfs' | 'dfs' | 'dijkstra' | 'greedy' | 'astar' | 'wastar';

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
}

export interface SearchStats {
  /** Vertices taken from the frontier and processed: the machine-independent measure of work. */
  expanded: number;
  /** Edges examined. */
  relaxed: number;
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
