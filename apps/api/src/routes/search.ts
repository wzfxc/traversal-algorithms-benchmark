/** Searches: one route, a comparison on one pair of points, and a grid. */
import { fitsGraph, fitsJps } from '@pathfinding/algorithms';
import type { Graph } from '@pathfinding/graph';
import {
  ALGORITHM_GRAPHS,
  compareRequestSchema,
  compareResponseSchema,
  encodeEnvelope,
  gridRouteRequestSchema,
  routeRequestSchema,
  routeResultSchema,
  unpackBits,
  type Metric,
  type RouteResult,
  type SearchOptions,
} from '@pathfinding/shared';
import type { FastifyReply } from 'fastify';

import type { App, Services } from '../app';
import { HttpError } from '../errors';
import type { CachedLandmarks } from '../graph-cache';
import type { Run, RunOutput } from '../tasks';

const invalid = (message: string) => new HttpError(400, 'invalid_request', message);

const DESCRIPTION =
  'JSON without a trace. With `options.trace` other than `none` the response is ' +
  '`application/octet-stream` (PFE1, see packages/shared/src/binary.ts): the same JSON ' +
  'followed by the trace triples.';

export function searchRoutes(app: App, { cache, routes, config }: Services): void {
  /** Apply the server limits and reject what no worker could run. */
  const prepare = (
    kind: 'grid' | 'road',
    graph: Pick<Graph, 'planar'>,
    runs: { algorithm: Run['algorithm']; options: SearchOptions }[],
  ): Run[] =>
    runs.map(({ algorithm, options }) => {
      if (!ALGORITHM_GRAPHS[algorithm].includes(kind)) {
        throw invalid(`Algorithm "${algorithm}" does not run on a ${kind} graph`);
      }
      if (algorithm === 'jps' && !fitsJps(graph)) {
        throw invalid('JPS needs diagonal steps and cells of equal cost');
      }
      if (options.heuristic && !fitsGraph(graph, options.heuristic)) {
        throw invalid(`Heuristic "${options.heuristic}" does not fit this graph`);
      }
      return {
        algorithm,
        options: {
          ...options,
          // Every trace is limited: a longer one is sampled.
          trace: options.trace === 'none' ? 'none' : 'sampled',
          maxTraceEvents: config.maxTraceEvents,
        },
      };
    });

  const toResults = (runs: Run[], outputs: RunOutput[]) => {
    const traces: Int32Array[] = [];
    let offset = 0;
    const results = outputs.map(({ result, optimal, coordinates }, i): RouteResult => {
      const { trace } = result;
      if (trace) traces.push(trace.events);
      const entry: RouteResult = {
        algorithm: runs[i]!.algorithm,
        found: result.found,
        optimal,
        cost: result.found ? result.cost : null,
        pathLengthMeters: result.pathLengthMeters,
        pathTimeSeconds: result.pathTimeSeconds,
        path: Array.from(result.path),
        coordinates,
        stats: result.stats,
        trace: trace && {
          offset,
          length: trace.events.length,
          totalEvents: trace.totalEvents,
          stride: trace.stride,
        },
      };
      offset += trace?.events.length ?? 0;
      return entry;
    });
    return { results, traces };
  };

  const send = (reply: FastifyReply, body: unknown, traces: Int32Array[]) =>
    traces.length === 0
      ? reply.send(body)
      : reply.type('application/octet-stream').send(Buffer.from(encodeEnvelope(body, traces)));

  const onRoad = async (
    graphId: string,
    source: number,
    target: number,
    requested: { algorithm: Run['algorithm']; options: SearchOptions }[],
  ) => {
    const { graph, key, buffer } = await cache.get(graphId);
    for (const vertex of [source, target]) {
      if (vertex >= graph.n) throw invalid(`Unknown vertex ${vertex}`);
    }
    const runs = prepare('road', graph, requested);
    // Computed on first use and cached, which may take a while on a large graph.
    const landmarks: Partial<Record<Metric, CachedLandmarks>> = {};
    for (const { algorithm, options } of runs) {
      if (algorithm === 'alt') {
        landmarks[options.metric] ??= await cache.landmarks(graphId, options.metric);
      }
    }
    const outputs = await routes.run({
      type: 'road',
      graphKey: key,
      buffer,
      maxSpeed: graph.maxSpeed,
      landmarks,
      source,
      target,
      runs,
    });
    return toResults(runs, outputs);
  };

  app.post(
    '/route',
    {
      schema: {
        description: DESCRIPTION,
        body: routeRequestSchema,
        response: { 200: routeResultSchema },
      },
    },
    async (request, reply) => {
      const { graphId, source, target, algorithm, options } = request.body;
      const { results, traces } = await onRoad(graphId, source, target, [{ algorithm, options }]);
      return send(reply, results[0], traces);
    },
  );

  app.post(
    '/route/compare',
    {
      schema: {
        description: DESCRIPTION,
        body: compareRequestSchema,
        response: { 200: compareResponseSchema },
      },
    },
    async (request, reply) => {
      const { graphId, source, target, runs } = request.body;
      const { results, traces } = await onRoad(graphId, source, target, runs);
      return send(reply, { results }, traces);
    },
  );

  app.post(
    '/grid/route',
    {
      schema: {
        description: DESCRIPTION,
        body: gridRouteRequestSchema,
        response: { 200: routeResultSchema },
      },
    },
    async (request, reply) => {
      const { width, height, walls, weights, start, goal, diagonal, algorithm, options } =
        request.body;
      const size = width * height;
      if (start >= size || goal >= size) throw invalid('Start or goal is outside the grid');
      if (options.metric !== 'length') throw invalid('A grid has only the "length" metric');

      const wallBytes = Buffer.from(walls, 'base64');
      if (wallBytes.length !== Math.ceil(size / 8)) {
        throw invalid(`walls must hold ${Math.ceil(size / 8)} bytes for ${size} cells`);
      }
      const weightBytes = weights === undefined ? undefined : Buffer.from(weights, 'base64');
      if (weightBytes && (weightBytes.length !== size || weightBytes.includes(0))) {
        throw invalid(`weights must hold ${size} bytes, each at least 1`);
      }
      const cells = unpackBits(wallBytes, size);
      if (cells[start] || cells[goal]) throw invalid('Start and goal must not be walls');

      // Whether all free cells cost the same, which JPS requires.
      const uniform = !weightBytes?.some((weight, cell) => weight !== 1 && !cells[cell]);
      const planar = { diagonal, cells: { width, blocked: cells, uniform } };
      const runs = prepare('grid', { planar }, [{ algorithm, options }]);
      const outputs = await routes.run({
        type: 'grid',
        grid: {
          width,
          height,
          diagonal,
          walls: cells,
          weights: weightBytes && new Uint8Array(weightBytes),
        },
        source: start,
        target: goal,
        runs,
      });
      const { results, traces } = toResults(runs, outputs);
      return send(reply, results[0], traces);
    },
  );
}
