import { BinaryHeap } from './heap';

/**
 * Per-vertex arrays reused by every search, so that a query allocates nothing per vertex.
 *
 * Instead of clearing the arrays before each query, an entry is valid only if its `seen` (or
 * `closed`) mark equals the current generation. All algorithms use the workspace the same way,
 * which keeps their measured times comparable.
 */
export class SearchWorkspace {
  readonly dist: Float64Array;
  /** Previous vertex on the best known path, -1 for the source. */
  readonly prev: Int32Array;
  /** Edge from `prev`, so that the path knows which of parallel edges it uses. */
  readonly prevEdge: Int32Array;
  /** `seen[v] === generation`: `dist`, `prev` and `prevEdge` of `v` belong to this query. */
  readonly seen: Uint32Array;
  /** `closed[v] === generation`: `v` has been expanded. */
  readonly closed: Uint32Array;
  /** Queue of BFS or stack of DFS: every vertex enters at most once. */
  readonly list: Int32Array;
  /** Next edge to try, for DFS. */
  readonly cursor: Int32Array;
  readonly heap = new BinaryHeap();
  generation = 0;
  private second?: SearchWorkspace;

  constructor(readonly capacity: number) {
    this.dist = new Float64Array(capacity);
    this.prev = new Int32Array(capacity);
    this.prevEdge = new Int32Array(capacity);
    this.seen = new Uint32Array(capacity);
    this.closed = new Uint32Array(capacity);
    this.list = new Int32Array(capacity);
    this.cursor = new Int32Array(capacity);
  }

  /**
   * The arrays of the backward half of a bidirectional search, allocated by the first one. A
   * bidirectional search calls `begin` on it too.
   */
  get backward(): SearchWorkspace {
    return (this.second ??= new SearchWorkspace(this.capacity));
  }

  /** Start a new query: forget everything from the previous one in O(1). */
  begin(): void {
    this.heap.clear();
    if (this.generation === 0xffffffff) {
      this.seen.fill(0);
      this.closed.fill(0);
      this.generation = 0;
    }
    this.generation++;
  }
}
