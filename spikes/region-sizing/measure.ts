/**
 * Prototype measurements on a built graph: load time, memory, Dijkstra and A* on random pairs.
 * The searches here are throwaway code, not the stage 3 implementation.
 *
 *     node --expose-gc --import tsx spikes/region-sizing/measure.ts <graph.bin>
 */
import { gzipSync } from 'node:zlib';
import { cpus } from 'node:os';

import { haversine, NearestNodeIndex, type Graph } from '../../packages/graph/src';
import { loadGraph } from '../../packages/graph/src/node';

const PAIRS = 100;
const WARMUP = 20;
const REPEATS = 5;

class Heap {
  keys = new Float64Array(1 << 16);
  items = new Int32Array(1 << 16);
  size = 0;

  push(key: number, item: number): void {
    if (this.size === this.keys.length) {
      const keys = new Float64Array(this.size * 2);
      const items = new Int32Array(this.size * 2);
      keys.set(this.keys);
      items.set(this.items);
      this.keys = keys;
      this.items = items;
    }
    let i = this.size++;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.keys[parent]! <= key) break;
      this.keys[i] = this.keys[parent]!;
      this.items[i] = this.items[parent]!;
      i = parent;
    }
    this.keys[i] = key;
    this.items[i] = item;
  }

  pop(): number {
    const top = this.items[0]!;
    const key = this.keys[--this.size]!;
    const item = this.items[this.size]!;
    let i = 0;
    for (;;) {
      let child = 2 * i + 1;
      if (child >= this.size) break;
      if (child + 1 < this.size && this.keys[child + 1]! < this.keys[child]!) child++;
      if (this.keys[child]! >= key) break;
      this.keys[i] = this.keys[child]!;
      this.items[i] = this.items[child]!;
      i = child;
    }
    this.keys[i] = key;
    this.items[i] = item;
    return top;
  }
}

/** Set to an array to record [type, node] events of the next search. */
let trace: number[] | null = null;

function createSearch(graph: Graph) {
  const dist = new Float64Array(graph.n);
  const seen = new Uint32Array(graph.n);
  const done = new Uint32Array(graph.n);
  const heap = new Heap();
  let generation = 0;
  const stats = { expanded: 0, pushes: 0, cost: Infinity, maxFrontier: 0 };

  /** `target = -1` explores everything; `reverse` walks the transposed graph. */
  return (
    source: number,
    target: number,
    metric: 'length' | 'time',
    astar: boolean,
    reverse = false,
  ) => {
    const { lat, lon } = graph;
    const offsets = reverse ? graph.reverse!.offsets : graph.offsets;
    const targets = reverse ? graph.reverse!.sources : graph.targets;
    const edgeIds = reverse ? graph.reverse!.edge : undefined;
    const weights = graph.weights[metric];
    const scale = metric === 'time' ? 1 / graph.maxSpeed : 1;
    const h = (v: number) =>
      astar ? haversine(lat[v]!, lon[v]!, lat[target]!, lon[target]!) * scale : 0;

    generation++;
    heap.size = 0;
    stats.expanded = 0;
    stats.pushes = 1;
    stats.cost = Infinity;
    stats.maxFrontier = 1;
    dist[source] = 0;
    seen[source] = generation;
    heap.push(h(source), source);

    while (heap.size > 0) {
      const v = heap.pop();
      if (done[v] === generation) continue;
      done[v] = generation;
      stats.expanded++;
      trace?.push(1, v);
      if (v === target) {
        stats.cost = dist[v]!;
        break;
      }
      for (let i = offsets[v]!; i < offsets[v + 1]!; i++) {
        const u = targets[i]!;
        const candidate = dist[v]! + weights[edgeIds ? edgeIds[i]! : i]!;
        if (seen[u] !== generation || candidate < dist[u]!) {
          dist[u] = candidate;
          seen[u] = generation;
          heap.push(candidate + h(u), u);
          stats.pushes++;
          trace?.push(0, u);
          if (heap.size > stats.maxFrontier) stats.maxFrontier = heap.size;
        }
      }
    }
    return stats;
  };
}

function mulberry32(seed: number): () => number {
  return () => {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const quantile = (values: number[], q: number): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
};
const median = (values: number[]) => quantile(values, 0.5);
const elapsedMs = (started: bigint) => Number(process.hrtime.bigint() - started) / 1e6;
const round = (value: number, digits = 2) => Number(value.toFixed(digits));

const path = process.argv[2]!;
const gc = (globalThis as { gc?: () => void }).gc!;

const loads: number[] = [];
for (let i = 0; i < 5; i++) {
  const started = process.hrtime.bigint();
  await loadGraph(path);
  loads.push(elapsedMs(started));
}

// Array buffers are released asynchronously: collect, yield, collect again.
const settle = async () => {
  gc();
  await new Promise((resolve) => setTimeout(resolve, 100));
  gc();
};

await settle();
const before = process.memoryUsage();
const graph = await loadGraph(path);
await settle();
const afterLoad = process.memoryUsage();
let started = process.hrtime.bigint();
const index = new NearestNodeIndex(graph);
const indexMs = elapsedMs(started);
index.nearest(graph.lat[0]!, graph.lon[0]!);
const search = createSearch(graph);

const random = mulberry32(42);
const pairs = Array.from({ length: PAIRS }, () => [
  Math.floor(random() * graph.n),
  Math.floor(random() * graph.n),
]) as [number, number][];

const queries: Record<string, unknown> = {};
for (const metric of ['length', 'time'] as const) {
  for (const astar of [false, true]) {
    for (let i = 0; i < WARMUP; i++) search(...pairs[i]!, metric, astar);
    gc();
    const times: number[] = [];
    const expanded: number[] = [];
    const events: number[] = [];
    const frontier: number[] = [];
    const costs: number[] = [];
    for (const [source, target] of pairs) {
      const samples: number[] = [];
      let stats = search(source, target, metric, astar);
      for (let r = 0; r < REPEATS; r++) {
        started = process.hrtime.bigint();
        stats = search(source, target, metric, astar);
        samples.push(elapsedMs(started));
      }
      times.push(median(samples));
      expanded.push(stats.expanded);
      events.push(stats.expanded + stats.pushes);
      frontier.push(stats.maxFrontier);
      costs.push(stats.cost);
    }
    queries[`${astar ? 'astar' : 'dijkstra'}-${metric}`] = {
      medianMs: round(median(times), 3),
      p95Ms: round(quantile(times, 0.95), 3),
      meanMs: round(times.reduce((a, b) => a + b) / times.length, 3),
      medianExpanded: median(expanded),
      medianTraceEvents: median(events),
      maxTraceEvents: Math.max(...events),
      maxFrontier: Math.max(...frontier),
      medianCost: round(median(costs), 0),
      costs,
    };
  }
}

// A* must find the same costs as Dijkstra, otherwise the numbers above mean nothing.
for (const metric of ['length', 'time']) {
  const a = queries[`dijkstra-${metric}`] as { costs?: number[] };
  const b = queries[`astar-${metric}`] as { costs?: number[] };
  const mismatches = a.costs!.filter((c, i) => Math.abs(c - b.costs![i]!) > 1e-6 * c).length;
  if (mismatches) throw new Error(`${mismatches} A* costs differ from Dijkstra (${metric})`);
  delete a.costs;
  delete b.costs;
}

// One-to-all searches are the unit of work of ALT preprocessing.
const oneToAll: number[] = [];
for (let i = 0; i < 7; i++) {
  const source = pairs[i]![0];
  started = process.hrtime.bigint();
  search(source, -1, 'length', false, i % 2 === 1);
  oneToAll.push(elapsedMs(started));
}

await settle();
const afterSearch = process.memoryUsage();

// Network for drawing: every polyline segment as two Float32 lon/lat points.
const segments = graph.m + graph.geometry!.coords.length / 2;
const flat = new Float32Array(segments * 4);
let k = 0;
for (let v = 0; v < graph.n; v++) {
  for (let e = graph.offsets[v]!; e < graph.offsets[v + 1]!; e++) {
    let x = graph.lon[v]!;
    let y = graph.lat[v]!;
    const to = graph.targets[e]!;
    for (let p = graph.geometry!.offsets[e]!; p <= graph.geometry!.offsets[e + 1]!; p++) {
      const last = p === graph.geometry!.offsets[e + 1];
      const nx = last ? graph.lon[to]! : graph.geometry!.coords[2 * p]!;
      const ny = last ? graph.lat[to]! : graph.geometry!.coords[2 * p + 1]!;
      flat.set([x, y, nx, ny], k);
      k += 4;
      x = nx;
      y = ny;
    }
  }
}

// The real trace of a whole-graph search, the largest one this graph can produce.
trace = [];
search(pairs[0]![0], -1, 'length', false);
const events = Int32Array.from(trace);
trace = null;

const mb = (bytes: number) => round(bytes / 1e6, 1);
console.log(
  JSON.stringify({
    path,
    cpu: cpus()[0]!.model,
    node: process.version,
    n: graph.n,
    m: graph.m,
    loadMs: round(median(loads), 1),
    graphMemoryMb: mb(afterLoad.arrayBuffers - before.arrayBuffers),
    totalArrayBuffersMb: mb(afterSearch.arrayBuffers - before.arrayBuffers),
    rssMb: mb(afterSearch.rss),
    indexMs: round(indexMs, 1),
    oneToAllMs: round(median(oneToAll), 1),
    segments,
    networkMb: mb(flat.byteLength),
    networkGzipMb: mb(gzipSync(flat).byteLength),
    fullTraceEvents: events.length / 2,
    fullTraceMb: mb(events.byteLength),
    fullTraceGzipMb: mb(gzipSync(events).byteLength),
    queries,
  }),
);
