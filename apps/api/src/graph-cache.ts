/**
 * Graphs and their ALT landmarks, loaded on demand into shared memory and kept while they fit into the memory limit,
 * the least recently used one leaving first.
 *
 * Room is made and reserved before a graph is read, and graphs are read one at a time, so that
 * simultaneous requests cannot allocate past the limit. The only excess allowed is a single
 * graph that is larger than the limit by itself, and it is logged.
 *
 * The limit bounds the cache, not the process. A dropped graph stays in memory while a request
 * uses it, and while it is the last graph a search worker served (see `worker.ts` and
 * docs/measurements/memory.md).
 */
import { landmarkPath, readLandmarks, type LandmarkRequest } from '@pathfinding/algorithms/node';
import { NearestNodeIndex, type Graph } from '@pathfinding/graph';
import { loadSharedGraph } from '@pathfinding/graph/node';
import { DEFAULT_LANDMARKS, type Landmarks, type Metric } from '@pathfinding/shared';

import type { Catalog, GraphMeta } from './catalog';
import type { PreprocessTask } from './tasks';

export interface CachedGraph {
  meta: GraphMeta;
  graph: Graph;
  /** Different for every load, also of the same graph after it was dropped. */
  key: string;
  /** The memory behind `graph`, handed to worker threads without copying. */
  buffer: SharedArrayBuffer;
  /** Built on first use. */
  nearest(): NearestNodeIndex;
}

export interface CachedLandmarks {
  key: string;
  /** Views over shared memory. */
  data: Landmarks;
}

export interface GraphCacheOptions {
  load?: typeof loadSharedGraph;
  warn?: (details: object, message: string) => void;
  /** Compute landmarks that are not on disk yet, outside the event loop. */
  preprocess?: (task: PreprocessTask) => Promise<void>;
}

/** Bytes per vertex of the nearest-vertex index (scaled longitudes and ids). */
const INDEX_BYTES_PER_VERTEX = 12;

interface Entry {
  loading: Promise<unknown>;
  /** Reserved from the start of reading; 0 while waiting for its turn. */
  bytes: number;
}

export class GraphCache {
  /** Insertion order is the order of use: the first entry is the oldest. */
  private readonly entries = new Map<string, Entry>();
  /** Settles when the load before the next one has ended. */
  private turn: Promise<unknown> = Promise.resolve();
  /** Landmarks being computed, by their file. */
  private readonly building = new Map<string, Promise<void>>();
  /**
   * Settles when the computation before the next one has ended. One at a time: a computation
   * occupies a search worker for a long while, and the others must stay free for searches.
   */
  private buildTurn: Promise<unknown> = Promise.resolve();
  private loads = 0;

  constructor(
    private readonly catalog: Catalog,
    private readonly limitBytes: number,
    private readonly options: GraphCacheOptions = {},
  ) {}

  /** Concurrent requests for one graph share a single load. */
  get(id: string): Promise<CachedGraph> {
    const meta = this.catalog.get(id);
    const bytes = meta.file_size + INDEX_BYTES_PER_VERTEX * meta.nodes;
    return this.reserve(id, bytes, () => this.read(meta));
  }

  /**
   * The landmarks of ALT: from memory, from the cache on disk, or computed now. Computing does
   * not hold up the loading of other graphs.
   */
  async landmarks(id: string, metric: Metric): Promise<CachedLandmarks> {
    const meta = this.catalog.get(id);
    const key = `${id}#alt-${metric}`;
    const request: LandmarkRequest = {
      graphsDir: this.catalog.directory,
      graphId: id,
      graphSha256: meta.file_sha256,
      metric,
      count: DEFAULT_LANDMARKS,
    };
    if (!this.entries.has(key)) await this.ensureFile(request);
    const bytes = 2 * Float64Array.BYTES_PER_ELEMENT * DEFAULT_LANDMARKS * meta.nodes;
    return this.reserve(key, bytes, async () => {
      const stored = await readLandmarks(request);
      if (!stored) throw new Error(`${landmarkPath(request)}: the landmarks cannot be read`);
      return { key: `${key}:${++this.loads}`, data: stored.landmarks };
    });
  }

  status(): { limitBytes: number; usedBytes: number; graphs: { id: string; bytes: number }[] } {
    const graphs = [...this.entries].map(([id, { bytes }]) => ({ id, bytes }));
    return {
      limitBytes: this.limitBytes,
      usedBytes: graphs.reduce((sum, g) => sum + g.bytes, 0),
      graphs,
    };
  }

  private ensureFile(request: LandmarkRequest): Promise<void> {
    const path = landmarkPath(request);
    let building = this.building.get(path);
    if (!building) {
      building = (async () => {
        if (await readLandmarks(request)) return;
        const { preprocess } = this.options;
        if (!preprocess) throw new Error(`${path} is missing: run \`pnpm bench preprocess\``);
        const { key, buffer, graph } = await this.get(request.graphId);
        const maxSpeed = graph.maxSpeed;
        const build = this.buildTurn.then(() =>
          preprocess({ type: 'preprocess', graphKey: key, buffer, maxSpeed, request }),
        );
        this.buildTurn = build.catch(() => {}); // the caller receives the error
        await build;
      })().finally(() => this.building.delete(path));
      this.building.set(path, building);
    }
    return building;
  }

  /** Make room, then read: the share of every value kept in the cache. */
  private reserve<T>(key: string, bytes: number, read: () => Promise<T>): Promise<T> {
    const cached = this.entries.get(key);
    if (cached) {
      this.entries.delete(key);
      this.entries.set(key, cached);
      return cached.loading as Promise<T>;
    }
    const entry: Entry = { bytes: 0, loading: Promise.resolve() };
    const loading = this.turn
      .then(() => {
        if (bytes > this.limitBytes) {
          this.options.warn?.(
            { graph: key, graphBytes: bytes, limitBytes: this.limitBytes },
            'graph is larger than the whole cache limit (GRAPH_CACHE_MB)',
          );
        }
        this.makeRoom(bytes);
        entry.bytes = bytes;
        return read();
      })
      .catch((error: unknown) => {
        this.entries.delete(key); // let the next request try again
        throw error;
      });
    entry.loading = loading;
    this.turn = loading.catch(() => {}); // the caller receives the error
    this.entries.set(key, entry);
    return loading;
  }

  private async read(meta: GraphMeta): Promise<CachedGraph> {
    const { graph, buffer } = await (this.options.load ?? loadSharedGraph)(this.catalog.path(meta));
    if (graph.n !== meta.nodes || graph.m !== meta.edges) {
      throw new Error(`${meta.id}: the graph file does not match its metadata`);
    }
    let index: NearestNodeIndex | undefined;
    const key = `${meta.id}:${++this.loads}`;
    return { meta, graph, key, buffer, nearest: () => (index ??= new NearestNodeIndex(graph)) };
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
