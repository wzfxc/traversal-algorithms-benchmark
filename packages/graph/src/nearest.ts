import type { Graph } from './graph';

/**
 * Static 2-d tree over vertex coordinates, to snap a map click to the nearest vertex.
 * Longitudes are scaled by the cosine of the mean latitude, which is accurate enough for
 * choosing a neighbour within the extent of a city or of Ukraine.
 */
export class NearestNodeIndex {
  private readonly x: Float64Array;
  private readonly y: Float64Array;
  /** Vertex ids arranged so that the median of every range splits it. */
  private readonly ids: Int32Array;
  private readonly lonScale: number;

  constructor(graph: Pick<Graph, 'n' | 'lat' | 'lon'>) {
    let latSum = 0;
    for (let v = 0; v < graph.n; v++) latSum += graph.lat[v]!;
    this.lonScale = Math.cos((latSum / Math.max(graph.n, 1)) * (Math.PI / 180));
    this.x = Float64Array.from(graph.lon, (lon) => lon * this.lonScale);
    this.y = graph.lat;
    this.ids = new Int32Array(graph.n);
    for (let v = 0; v < graph.n; v++) this.ids[v] = v;
    this.build(0, graph.n - 1, 0);
  }

  /** Nearest vertex to the point, or -1 for an empty graph. */
  nearest(lat: number, lon: number): number {
    const px = lon * this.lonScale;
    let best = -1;
    let bestDistance = Infinity;

    const visit = (low: number, high: number, axis: number): void => {
      if (low > high) return;
      const middle = (low + high) >> 1;
      const id = this.ids[middle]!;
      const dx = this.x[id]! - px;
      const dy = this.y[id]! - lat;
      const distance = dx * dx + dy * dy;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = id;
      }
      // Positive when the vertex lies after the query point along the split axis.
      const delta = axis === 0 ? dx : dy;
      const next = axis ^ 1;
      if (delta > 0) visit(low, middle - 1, next);
      else visit(middle + 1, high, next);
      // The other side can only help if the splitting line is closer than the best so far.
      if (delta * delta < bestDistance) {
        if (delta > 0) visit(middle + 1, high, next);
        else visit(low, middle - 1, next);
      }
    };

    visit(0, this.ids.length - 1, 0);
    return best;
  }

  private build(low: number, high: number, axis: number): void {
    if (low >= high) return;
    const middle = (low + high) >> 1;
    this.select(low, high, middle, axis === 0 ? this.x : this.y);
    this.build(low, middle - 1, axis ^ 1);
    this.build(middle + 1, high, axis ^ 1);
  }

  /** Quickselect: put the k-th smallest of the range at k, smaller ones before it. */
  private select(low: number, high: number, k: number, key: Float64Array): void {
    const ids = this.ids;
    while (low < high) {
      const pivot = key[ids[(low + high) >> 1]!]!;
      let i = low;
      let j = high;
      while (i <= j) {
        while (key[ids[i]!]! < pivot) i++;
        while (key[ids[j]!]! > pivot) j--;
        if (i <= j) {
          const swap = ids[i]!;
          ids[i++] = ids[j]!;
          ids[j--] = swap;
        }
      }
      if (k <= j) high = j;
      else if (k >= i) low = i;
      else return;
    }
  }
}
