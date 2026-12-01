/**
 * Graphs loaded on demand into shared memory and kept while they fit into the memory limit,
 * the least recently used one leaving first.
 *
 * Room is made and reserved before a graph is read, and graphs are read one at a time, so that
 * simultaneous requests cannot allocate past the limit. The only excess allowed is a single
 * graph that is larger than the limit by itself. A dropped graph is freed once the requests
 * still using it have finished.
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
  /** Reserved from the start of reading; 0 while waiting for its turn. */
  bytes: number;
}

export class GraphCache {
  /** Insertion order is the order of use: the first entry is the oldest. */
  private readonly entries = new Map<string, Entry>();
  /** Settles when the load before the next one has ended. */
  private turn: Promise<unknown> = Promise.resolve();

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
    entry.loading = this.turn
      .then(() => {
        const bytes = meta.file_size + INDEX_BYTES_PER_VERTEX * meta.nodes;
        this.makeRoom(bytes);
        entry.bytes = bytes;
        return this.read(meta);
      })
      .catch((error: unknown) => {
        this.entries.delete(id); // let the next request try again
        throw error;
      });
    this.turn = entry.loading.catch(() => {}); // the caller receives the error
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

  /**
   * Drop the oldest graphs until `bytes` more fit. Called between loads, so every entry with a
   * reserved size is fully loaded; waiting ones have none.
   */
  private makeRoom(bytes: number): void {
    let used = this.status().usedBytes;
    for (const [id, entry] of this.entries) {
      if (used + bytes <= this.limitBytes) break;
      if (entry.bytes === 0) continue;
      this.entries.delete(id);
      used -= entry.bytes;
    }
  }
}
