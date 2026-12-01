/** What every algorithm does before and after its own loop. */
import type { Graph } from '@pathfinding/graph';
import type { SearchOptions, SearchResult, SearchStats } from '@pathfinding/shared';

import { createRecorder, type TraceRecorder } from './trace';
import { SearchWorkspace } from './workspace';

// Available in browsers and Node alike; declared here to keep both out of the type settings.
declare const performance: { now(): number };

export type PathfindingAlgorithm = (
  graph: Graph,
  source: number,
  target: number,
  options: SearchOptions,
  /** Pass the same one to repeated queries on a graph to avoid reallocating. */
  workspace?: SearchWorkspace,
) => SearchResult;

export interface Query {
  workspace: SearchWorkspace;
  recorder: TraceRecorder | null;
  stats: SearchStats;
  maxExpanded: number;
  started: number;
}

export function startQuery(
  graph: Graph,
  source: number,
  target: number,
  options: SearchOptions,
  workspace?: SearchWorkspace,
): Query {
  for (const vertex of [source, target]) {
    if (!(Number.isInteger(vertex) && vertex >= 0 && vertex < graph.n)) {
      throw new RangeError(`Unknown vertex ${vertex}`);
    }
  }
  if (workspace && workspace.capacity < graph.n) {
    throw new RangeError('The workspace is too small for this graph');
  }
  const started = performance.now();
  const own = workspace ?? new SearchWorkspace(graph.n);
  own.begin();
  return {
    workspace: own,
    recorder: createRecorder(options),
    stats: {
      expanded: 0,
      relaxed: 0,
      pushes: 0,
      pops: 0,
      maxFrontier: 0,
      timeMs: 0,
      pathNodes: 0,
      limitReached: false,
    },
    maxExpanded: options.maxExpanded ?? Infinity,
    started,
  };
}

/** Rebuild the path from the `prev` links and assemble the result. */
export function finishQuery(
  graph: Graph,
  source: number,
  target: number,
  options: SearchOptions,
  query: Query,
  found: boolean,
): SearchResult {
  const { prev, prevEdge } = query.workspace;
  let path = new Int32Array(0);
  let pathEdges = new Int32Array(0);
  let cost = Infinity;
  let pathLengthMeters = 0;
  let pathTimeSeconds = 0;

  if (found) {
    let count = 1;
    for (let v = target; v !== source; v = prev[v]!) count++;
    path = new Int32Array(count);
    pathEdges = new Int32Array(count - 1);
    for (let v = target, i = count - 1; i > 0; v = prev[v]!, i--) {
      path[i] = v;
      pathEdges[i - 1] = prevEdge[v]!;
    }
    path[0] = source;
    // Summed from the source, in the order in which a search accumulates its distances.
    const weights = graph.weights[options.metric];
    cost = 0;
    for (const e of pathEdges) {
      cost += weights[e]!;
      pathLengthMeters += graph.weights.length[e]!;
      pathTimeSeconds += graph.weights.time[e]!;
    }
  }

  query.stats.pathNodes = path.length;
  query.stats.timeMs = performance.now() - query.started;
  return {
    found,
    path,
    pathEdges,
    cost,
    pathLengthMeters,
    pathTimeSeconds,
    stats: query.stats,
    ...(query.recorder && { trace: query.recorder.finish() }),
  };
}
