/** Coordinates of roads from the graph arrays. */
import type { Graph } from '@pathfinding/graph';
import type { Network } from '@pathfinding/shared';

/** Rounded to about 10 cm, finer than the Float32 road geometry and compact in JSON. */
const round = (degrees: number) => Math.round(degrees * 1e6) / 1e6;

/** Append the points of edge `e` that follow its source vertex. */
function pushEdge(graph: Graph, e: number, into: [number, number][]): void {
  const { geometry, targets, lat, lon } = graph;
  if (geometry) {
    for (let p = geometry.offsets[e]!; p < geometry.offsets[e + 1]!; p++) {
      into.push([round(geometry.coords[2 * p]!), round(geometry.coords[2 * p + 1]!)]);
    }
  }
  const v = targets[e]!;
  into.push([round(lon[v]!), round(lat[v]!)]);
}

export function pathCoordinates(
  graph: Graph,
  path: Int32Array,
  pathEdges: Int32Array,
): [number, number][] {
  if (path.length === 0) return [];
  const start = path[0]!;
  const points: [number, number][] = [[round(graph.lon[start]!), round(graph.lat[start]!)]];
  for (const e of pathEdges) pushEdge(graph, e, points);
  return points;
}

/**
 * The graph for drawing: vertex positions and, if asked, one polyline per road. A two-way road
 * is two edges with mirrored geometry and is drawn once.
 */
export function networkOf(graph: Graph, withLines: boolean): Network {
  const vertices = new Float32Array(2 * graph.n);
  for (let v = 0; v < graph.n; v++) {
    vertices[2 * v] = graph.lon[v]!;
    vertices[2 * v + 1] = graph.lat[v]!;
  }
  if (!withLines) return { vertices };

  const { offsets, targets, weights } = graph;
  const mirrored = (from: number, e: number): boolean => {
    const to = targets[e]!;
    for (let back = offsets[to]!; back < offsets[to + 1]!; back++) {
      if (targets[back] === from && weights.length[back] === weights.length[e]) return true;
    }
    return false;
  };
  const starts = [0];
  const points: [number, number][] = [];
  for (let v = 0; v < graph.n; v++) {
    for (let e = offsets[v]!; e < offsets[v + 1]!; e++) {
      if (targets[e]! < v && mirrored(v, e)) continue;
      points.push([graph.lon[v]!, graph.lat[v]!]);
      pushEdge(graph, e, points);
      starts.push(points.length);
    }
  }
  return {
    vertices,
    lines: { starts: Uint32Array.from(starts), points: Float32Array.from(points.flat()) },
  };
}
