/**
 * A trace turned into arrays for the GPU. Every element carries the numbers of the events that
 * show and hide it, so that replaying only moves a filter range: nothing is uploaded again.
 */
import { TRACE_EVENT } from '@pathfinding/shared';

/** "Never expanded": larger than any event number. */
const NEVER = 2e9;

export interface Tree {
  length: number;
  source: Float32Array;
  target: Float32Array;
  /** Event that expanded the vertex. */
  shownAt: Float32Array;
}

export interface TraceGeometry {
  /** Search tree: one line from the previous vertex to every expanded one. */
  tree: Tree;
  /** The tree of the search from the goal, of a bidirectional algorithm. */
  backwardTree: Tree;
  /** Dots of the frontier. */
  frontier: {
    length: number;
    positions: Float32Array;
    /** Pairs: the event that added the vertex and the one that expanded it. */
    times: Float32Array;
  };
}

/** `vertices` are `[lon, lat]` pairs of the graph, `events` `[type, node, prev]` triples. */
export function buildTraceGeometry(events: Int32Array, vertices: Float32Array): TraceGeometry {
  const count = events.length / 3;
  let forwardCount = 0;
  let backwardCount = 0;
  let frontierCount = 0;
  for (let i = 0; i < count; i++) {
    const type = events[3 * i];
    if (type === TRACE_EVENT.frontier) frontierCount++;
    else if (events[3 * i + 2]! < 0) continue;
    else if (type === TRACE_EVENT.expanded) forwardCount++;
    else if (type === TRACE_EVENT.expandedBackward) backwardCount++;
  }

  const emptyTree = (length: number): Tree => ({
    length,
    source: new Float32Array(2 * length),
    target: new Float32Array(2 * length),
    shownAt: new Float32Array(length),
  });
  const tree = emptyTree(forwardCount);
  const backwardTree = emptyTree(backwardCount);
  const frontier = {
    length: frontierCount,
    positions: new Float32Array(2 * frontierCount),
    times: new Float32Array(2 * frontierCount),
  };
  const place = (into: Float32Array, at: number, vertex: number) => {
    into[2 * at] = vertices[2 * vertex]!;
    into[2 * at + 1] = vertices[2 * vertex + 1]!;
  };

  // Backwards, so that the expansion following every frontier event is already known.
  const expandedAt = new Map<number, number>();
  let line = forwardCount;
  let backwardLine = backwardCount;
  let dot = frontierCount;
  for (let i = count - 1; i >= 0; i--) {
    const type = events[3 * i]!;
    const node = events[3 * i + 1]!;
    const prev = events[3 * i + 2]!;
    if (type === TRACE_EVENT.frontier) {
      dot--;
      place(frontier.positions, dot, node);
      frontier.times[2 * dot] = i;
      frontier.times[2 * dot + 1] = expandedAt.get(node) ?? NEVER;
    } else if (type !== TRACE_EVENT.meeting) {
      expandedAt.set(node, i);
      if (prev < 0) continue; // an end of the search has no line leading to it
      const forward = type === TRACE_EVENT.expanded;
      const into = forward ? tree : backwardTree;
      const at = forward ? --line : --backwardLine;
      place(into.source, at, prev);
      place(into.target, at, node);
      into.shownAt[at] = i;
    }
  }
  return { tree, backwardTree, frontier };
}

/**
 * Filter ranges after `position` events have been applied (events `0 .. position - 1`).
 * A tree line shows once its event is applied; a frontier dot from its event until the expansion.
 */
export function filterRanges(position: number): {
  tree: [number, number];
  frontier: [[number, number], [number, number]];
} {
  const last = position - 0.5;
  return {
    tree: [-1, last],
    frontier: [
      [-1, last],
      [last, 2 * NEVER],
    ],
  };
}

/** Road polylines as separate segments, for a line layer. */
export function segmentsOf(lines: { starts: Uint32Array; points: Float32Array }): {
  length: number;
  source: Float32Array;
  target: Float32Array;
} {
  const paths = lines.starts.length - 1;
  const length = lines.points.length / 2 - paths;
  const source = new Float32Array(2 * length);
  const target = new Float32Array(2 * length);
  let at = 0;
  for (let path = 0; path < paths; path++) {
    for (let p = lines.starts[path]!; p < lines.starts[path + 1]! - 1; p++, at++) {
      source.set(lines.points.subarray(2 * p, 2 * p + 2), 2 * at);
      target.set(lines.points.subarray(2 * p + 2, 2 * p + 4), 2 * at);
    }
  }
  return { length, source, target };
}
