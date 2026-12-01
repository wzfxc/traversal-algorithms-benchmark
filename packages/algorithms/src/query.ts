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
      scanned: -1, // set by JPS; otherwise it equals `relaxed`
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

/** A bidirectional search starts a second set of arrays too. */
export function startBidirectionalQuery(
  graph: Graph,
  source: number,
  target: number,
  options: SearchOptions,
  workspace?: SearchWorkspace,
): Query {
  if (!graph.reverse) throw new RangeError('A bidirectional search needs the transposed graph');
  const query = startQuery(graph, source, target, options, workspace);
  query.workspace.backward.begin();
  return query;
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
  }
  return assembleResult(graph, options, query, found, path, pathEdges);
}

/**
 * The path of a bidirectional search through `meet`: the forward links lead from it back to the
 * source, the backward links (`prev` is there the next vertex) on to the target.
 */
export function finishBidirectional(
  graph: Graph,
  source: number,
  target: number,
  options: SearchOptions,
  query: Query,
  meet: number,
): SearchResult {
  const vertices: number[] = [];
  const edges: number[] = [];
  const found = meet >= 0;
  if (found) {
    const forward = query.workspace;
    for (let v = meet; v !== source; v = forward.prev[v]!) {
      vertices.push(v);
      edges.push(forward.prevEdge[v]!);
    }
    vertices.push(source);
    vertices.reverse();
    edges.reverse();
    const backward = query.workspace.backward;
    for (let v = meet; v !== target; v = backward.prev[v]!) {
      edges.push(backward.prevEdge[v]!);
      vertices.push(backward.prev[v]!);
    }
  }
  return assembleResult(
    graph,
    options,
    query,
    found,
    Int32Array.from(vertices),
    Int32Array.from(edges),
  );
}

/** Sum the weights along a path and close the statistics. */
export function assembleResult(
  graph: Graph,
  options: SearchOptions,
  query: Query,
  found: boolean,
  path: Int32Array,
  pathEdges: Int32Array,
): SearchResult {
  let cost = found ? 0 : Infinity;
  let pathLengthMeters = 0;
  let pathTimeSeconds = 0;
  // Summed from the source, in the order in which a search accumulates its distances.
  const weights = graph.weights[options.metric];
  for (const e of pathEdges) {
    cost += weights[e]!;
    pathLengthMeters += graph.weights.length[e]!;
    pathTimeSeconds += graph.weights.time[e]!;
  }

  if (query.stats.scanned < 0) query.stats.scanned = query.stats.relaxed;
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
