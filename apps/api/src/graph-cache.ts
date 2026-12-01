/**
 * Graphs loaded on demand into shared memory and kept while they fit into the memory limit,
 * the least recently used one leaving first.
 */
import { NearestNodeIndex, type Graph } from '@pathfinding/graph';
import { loadSharedGraph } from '@pathfinding/graph/node';

import type { Catalog, GraphMeta } from './catalog';

export interface CachedGraph {
  meta: GraphMeta;
  graph: Graph;
  /** The memory behind `graph`, handed to worker threads without copying. */
  buffer: SharedArrayBuffer;
  /** Built on first use. */
  nearest(): NearestNodeIndex;
}

/** Bytes per vertex of the nearest-vertex index (scaled longitudes and ids). */
const INDEX_BYTES_PER_VERTEX = 12;

interface Entry {
  loading: Promise<CachedGraph>;
  /** 0 while loading. */
  bytes: number;
}

export class GraphCache {
  /** Insertion order is the order of use: the first entry is the oldest. */
  private readonly entries = new Map<string, Entry>();

  constructor(
    private readonly catalog: Catalog,
    private readonly limitBytes: number,
    private readonly load = loadSharedGraph,
  ) {}

  /** Concurrent requests for one graph share a single load. */
  get(id: string): Promise<CachedGraph> {
    const meta = this.catalog.get(id);
    const cached = this.entries.get(id);
    if (cached) {
      this.entries.delete(id);
      this.entries.set(id, cached);
      return cached.loading;
    }
    const entry: Entry = { bytes: 0, loading: undefined as unknown as Promise<CachedGraph> };
    entry.loading = this.read(meta).then(
      (graph) => {
        entry.bytes = graph.buffer.byteLength + INDEX_BYTES_PER_VERTEX * graph.graph.n;
        this.evict(id);
        return graph;
      },
      (error: unknown) => {
        this.entries.delete(id); // let the next request try again
        throw error;
      },
    );
    this.entries.set(id, entry);
    return entry.loading;
  }

  status(): { limitBytes: number; usedBytes: number; graphs: { id: string; bytes: number }[] } {
    const graphs = [...this.entries].map(([id, { bytes }]) => ({ id, bytes }));
    return {
      limitBytes: this.limitBytes,
      usedBytes: graphs.reduce((sum, g) => sum + g.bytes, 0),
      graphs,
    };
  }

  private async read(meta: GraphMeta): Promise<CachedGraph> {
    const { graph, buffer } = await this.load(this.catalog.path(meta));
    if (graph.n !== meta.nodes || graph.m !== meta.edges) {
      throw new Error(`${meta.id}: the graph file does not match its metadata`);
    }
    let index: NearestNodeIndex | undefined;
    return { meta, graph, buffer, nearest: () => (index ??= new NearestNodeIndex(graph)) };
  }

  /** Drop the oldest loaded graphs until the limit is met; the one just loaded stays. */
  private evict(keep: string): void {
    let used = this.status().usedBytes;
    for (const [id, entry] of this.entries) {
      if (used <= this.limitBytes) break;
      if (id === keep || entry.bytes === 0) continue;
      this.entries.delete(id);
      used -= entry.bytes;
    }
  }
}
