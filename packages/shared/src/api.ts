/** Requests and responses of the HTTP API: validated by the server, typed for the frontend. */
import { z } from 'zod';

import { ALGORITHM_IDS } from './search';

export const MAX_GRID_SIDE = 300;
export const MAX_COMPARED = 4;

export const GRAPH_KINDS = ['test', 'city', 'oblast', 'union', 'national', 'full'] as const;
export type GraphKind = (typeof GRAPH_KINDS)[number];
/** Kinds whose whole road network may be drawn ("show network"). */
export const NETWORK_LINE_KINDS: readonly GraphKind[] = ['test', 'city', 'oblast', 'national'];

export const algorithmIdSchema = z.enum(ALGORITHM_IDS);
export const heuristicSchema = z.enum([
  'haversine',
  'equirectangular',
  'manhattan',
  'octile',
  'euclidean',
  'zero',
]);
export const metricSchema = z.enum(['length', 'time']);

export const searchOptionsSchema = z.object({
  metric: metricSchema.default('length'),
  heuristic: heuristicSchema.optional(),
  weight: z.number().min(1).max(3).optional(),
  /** `full` is still sampled above the server's event limit. */
  trace: z.enum(['none', 'full', 'sampled']).default('none'),
  maxExpanded: z.int().positive().optional(),
});

export const graphIdSchema = z.string().regex(/^[a-z0-9-]{1,64}$/);
const vertex = z.int().nonnegative();

export const routeRequestSchema = z.object({
  graphId: graphIdSchema,
  source: vertex,
  target: vertex,
  algorithm: algorithmIdSchema,
  options: searchOptionsSchema.prefault({}),
});

const runSchema = z.object({
  algorithm: algorithmIdSchema,
  options: searchOptionsSchema.prefault({}),
});

export const compareRequestSchema = z.object({
  graphId: graphIdSchema,
  source: vertex,
  target: vertex,
  runs: z.array(runSchema).min(1).max(MAX_COMPARED),
});

const side = z.int().min(1).max(MAX_GRID_SIDE);
const base64 = z.base64();

export const gridRouteRequestSchema = z.object({
  width: side,
  height: side,
  /** Bit `i` (least significant first) of the bytes: cell `i` is a wall. */
  walls: base64,
  /** One byte per cell, 1 to 255: cost multiplier of entering it. */
  weights: base64.optional(),
  /** Cell indices, `row * width + col`. */
  start: vertex,
  goal: vertex,
  diagonal: z.boolean().default(false),
  algorithm: algorithmIdSchema,
  options: searchOptionsSchema.prefault({}),
});

export const searchStatsSchema = z.object({
  expanded: z.int(),
  relaxed: z.int(),
  scanned: z.int(),
  pushes: z.int(),
  pops: z.int(),
  maxFrontier: z.int(),
  timeMs: z.number(),
  pathNodes: z.int(),
  limitReached: z.boolean(),
});

export const routeResultSchema = z.object({
  algorithm: algorithmIdSchema,
  found: z.boolean(),
  /** Whether the algorithm guarantees the minimum cost with these options. */
  optimal: z.boolean(),
  /** `null` if there is no path. */
  cost: z.number().nullable(),
  pathLengthMeters: z.number(),
  pathTimeSeconds: z.number(),
  /** Vertex ids (cell indices on a grid). */
  path: z.array(z.int()),
  /** The path along the road geometry, `[lon, lat]`; absent for grids. */
  coordinates: z.array(z.tuple([z.number(), z.number()])).optional(),
  stats: searchStatsSchema,
  /** Where this trace lies in the binary part of the response, in Int32 elements. */
  trace: z
    .object({ offset: z.int(), length: z.int(), totalEvents: z.int(), stride: z.int() })
    .optional(),
});

export const compareResponseSchema = z.object({ results: z.array(routeResultSchema) });

export const graphSummarySchema = z.object({
  id: z.string(),
  kind: z.enum(GRAPH_KINDS),
  name: z.string(),
  nodes: z.int(),
  edges: z.int(),
  /** min lon, min lat, max lon, max lat */
  bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  center: z.object({ lat: z.number(), lon: z.number() }),
  areaKm2: z.number(),
  partial: z.boolean(),
  partialReason: z.string().nullable(),
  /** Share of the road length of the area that the graph covers. */
  keptRoadShare: z.number(),
});

export const anchorSchema = z.object({
  name: z.string(),
  population: z.int().nullable(),
  vertex: z.int(),
  lat: z.number(),
  lon: z.number(),
});

export const nearestQuerySchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lon: z.coerce.number().min(-180).max(180),
});

export const nearestResponseSchema = z.object({
  vertex: z.int(),
  lat: z.number(),
  lon: z.number(),
  distanceMeters: z.number(),
});

export const algorithmInfoSchema = z.object({
  id: algorithmIdSchema,
  name: z.string(),
  description: z.string(),
  complexity: z.string(),
  guarantee: z.string(),
  usesHeuristic: z.boolean(),
  usesWeight: z.boolean(),
  availableOn: z.array(z.enum(['grid', 'road'])),
});

export const heuristicInfoSchema = z.object({
  id: heuristicSchema,
  on: z.enum(['map', 'grid', 'any']),
  admissible: z.boolean(),
  needsStraightSteps: z.boolean(),
});

export const algorithmsResponseSchema = z.object({
  algorithms: z.array(algorithmInfoSchema),
  heuristics: z.array(heuristicInfoSchema),
});

export const errorResponseSchema = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});

export type RouteRequest = z.input<typeof routeRequestSchema>;
export type CompareRequest = z.input<typeof compareRequestSchema>;
export type GridRouteRequest = z.input<typeof gridRouteRequestSchema>;
export type RouteResult = z.infer<typeof routeResultSchema>;
export type GraphSummary = z.infer<typeof graphSummarySchema>;
export type Anchor = z.infer<typeof anchorSchema>;
export type AlgorithmsResponse = z.infer<typeof algorithmsResponseSchema>;
export type ApiError = z.infer<typeof errorResponseSchema>;
