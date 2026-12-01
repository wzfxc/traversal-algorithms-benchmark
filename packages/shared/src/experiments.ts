/** A benchmark experiment: its configuration and what the API answers about it. */
import { z } from 'zod';

import {
  algorithmIdSchema,
  GRAPH_KINDS,
  graphIdSchema,
  heuristicSchema,
  metricSchema,
  type GraphKind,
} from './api';
import { isGridId } from './grids';
import { ALGORITHM_NAMES } from './palette';
import { LANDMARK_STRATEGIES, type AlgorithmId, type HeuristicKind } from './search';

/** Limits of experiments started from the web page (docs/SPEC.md, 9.1). */
export const ONLINE_LIMITS = {
  pairs: 200,
  graphs: 5,
  repeats: 10,
  algorithms: 10,
  queued: 10,
} as const;

/** Cost may differ from the optimum by rounding only: the relative tolerance of every check. */
export const COST_TOLERANCE = 1e-9;

/** Pairs per graph unless the configuration says otherwise (docs/SPEC.md, 11.2). */
export const defaultPairs = (kind: GraphKind | 'grid'): number =>
  kind === 'union' || kind === 'full' ? 300 : 1000;

export const ISOLATIONS = ['thread', 'process'] as const;
export type Isolation = (typeof ISOLATIONS)[number];

/** One measured configuration: an algorithm with the options that change its behaviour. */
export const variantSchema = z.strictObject({
  algorithm: algorithmIdSchema,
  heuristic: heuristicSchema.optional(),
  weight: z.number().min(1).max(3).optional(),
  /** Number of landmarks of ALT. */
  landmarks: z.int().min(1).max(64).optional(),
});

const count = z.int().positive();

export const experimentConfigSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  graphs: z.array(graphIdSchema).min(1),
  algorithms: z.array(variantSchema).min(1),
  metric: metricSchema.default('length'),
  /**
   * `random`: independent random pairs. `rank`: from random sources, the targets that Dijkstra
   * expands as number 2^k. `anchors`: every pair of the towns of the graph (E7), a fixed set, so
   * that `pairs` has no meaning.
   */
  sampling: z.enum(['random', 'rank', 'anchors']).default('random'),
  /** Per graph; the number of sources with `rank`. Default: by the kind of the graph. */
  pairs: count.max(100_000).optional(),
  repeats: count.max(50).default(5),
  seed: z.int().nonnegative().default(42),
  /** How ALT chooses its landmarks. */
  landmarkStrategy: z.enum(LANDMARK_STRATEGIES).default('avoid'),
  /** Pairs every algorithm runs before the measurements, so that V8 compiles the hot code. */
  warmup: z.int().nonnegative().max(500).default(30),
  /** Graphs that cover only a part of their area are skipped unless this is set. */
  includePartial: z.boolean().default(false),
  /** Where each variant is measured, apart from the others (docs/SPEC.md, 11.2). */
  isolation: z.enum(ISOLATIONS).default('process'),
  /**
   * Restrict the measuring processes to the performance cores of a hybrid processor. Needs
   * `isolation: process`: threads of one process cannot be restricted apart from it.
   */
  pinPerformanceCores: z.boolean().default(true),
  /** Refuse to run on battery: for final timings. */
  requireAcPower: z.boolean().default(false),
  /**
   * Measure the pairs of the newest complete experiment of this name instead of generating
   * them: so that experiments that differ in the metric (E4) compare the same queries.
   */
  pairsFrom: z.string().trim().min(1).max(100).optional(),
});

export const onlineExperimentSchema = experimentConfigSchema
  .omit({
    sampling: true,
    requireAcPower: true,
    warmup: true,
    pairsFrom: true,
    landmarkStrategy: true,
    isolation: true,
    pinPerformanceCores: true,
  })
  .extend({
    // Road graphs only: a grid is generated while the request is being planned, which a large
    // one would turn into seconds of a blocked server.
    graphs: z
      .array(graphIdSchema.refine((id) => !isGridId(id), 'Grid experiments run through the CLI'))
      .min(1)
      .max(ONLINE_LIMITS.graphs),
    algorithms: z.array(variantSchema).min(1).max(ONLINE_LIMITS.algorithms),
    pairs: count.max(ONLINE_LIMITS.pairs),
    repeats: count.max(ONLINE_LIMITS.repeats).default(3),
  });

export type Variant = z.infer<typeof variantSchema>;
export type ExperimentConfig = z.infer<typeof experimentConfigSchema>;
export type ExperimentConfigInput = z.input<typeof experimentConfigSchema>;
export type OnlineExperiment = z.input<typeof onlineExperimentSchema>;

export function variantLabel(variant: {
  algorithm: AlgorithmId;
  heuristic?: HeuristicKind;
  weight?: number;
  landmarks?: number;
}): string {
  const details = [
    // The default heuristic of the road graphs goes without saying.
    variant.heuristic && variant.heuristic !== 'haversine' ? variant.heuristic : undefined,
    variant.weight === undefined ? undefined : `w=${variant.weight}`,
    variant.landmarks === undefined ? undefined : `k=${variant.landmarks}`,
  ].filter(Boolean);
  const name = ALGORITHM_NAMES[variant.algorithm];
  return details.length ? `${name} (${details.join(', ')})` : name;
}

const plannedGraphSchema = z.object({
  id: z.string(),
  kind: z.enum([...GRAPH_KINDS, 'grid']),
  nodes: z.int(),
  edges: z.int(),
  /** Pairs to measure. */
  pairs: z.int(),
  /** A rebuilt graph has other vertices: its stored pairs could not be continued. */
  fileSha256: z.string(),
  /** The vertices of the towns, with `sampling: anchors`. */
  anchors: z.array(z.int()).optional(),
  /** Those of `anchors` that are the centres of oblasts: a second summary covers their pairs. */
  centres: z.array(z.int()).optional(),
});

/** The configuration as stored: with the graphs it resolved to. */
export const storedConfigSchema = experimentConfigSchema.extend({
  plan: z.object({
    graphs: z.array(plannedGraphSchema),
    skippedPartial: z.array(z.string()),
    /** The experiment `pairsFrom` stood for when this one was planned. */
    pairsExperimentId: z.int().optional(),
  }),
});

export type PlannedGraph = z.infer<typeof plannedGraphSchema>;
export type StoredConfig = z.infer<typeof storedConfigSchema>;

const powerSchema = z.object({
  source: z.enum(['ac', 'battery', 'unknown']),
  plan: z.string().nullable(),
  /** The Windows power mode (overlay of the plan), such as `best-performance`. */
  mode: z.string().nullable().optional(),
});

export type Power = z.infer<typeof powerSchema>;

export const environmentSchema = z.object({
  startedAt: z.string(),
  cpu: z.string(),
  cores: z.int(),
  ramBytes: z.number(),
  os: z.string(),
  node: z.string(),
  v8: z.string(),
  gitCommit: z.string().nullable(),
  /** Uncommitted changes in the working tree. */
  gitDirty: z.boolean().nullable(),
  power: powerSchema,
  /** Absent if the session was killed before it could look. */
  powerAtEnd: powerSchema.optional(),
  /** The processors the measuring processes were restricted to, e.g. `0xff`. */
  affinity: z.string().nullable().optional(),
  workers: z.int(),
});

export type Environment = z.infer<typeof environmentSchema>;

/**
 * Differences of timings below this share are not significant: it is the spread between equal
 * runs on the measuring machine (docs/measurements/isolation.md).
 */
export const SIGNIFICANCE_PERCENT = 7;

export const experimentSchema = z.object({
  id: z.int(),
  name: z.string(),
  source: z.enum(['cli', 'web']),
  status: z.enum(['queued', 'running', 'done', 'failed']),
  config: storedConfigSchema,
  /** One entry per session: an interrupted experiment may be continued later. */
  sessions: z.array(environmentSchema),
  /** The power source or plan was not the same all the time: timings are suspect. */
  powerChanged: z.boolean(),
  /** A service series, hidden from the list unless asked for. */
  archived: z.boolean(),
  createdAt: z.string(),
  finishedAt: z.string().nullable(),
  error: z.string().nullable(),
  progress: z.object({ done: z.int(), total: z.int() }),
});

export const experimentsResponseSchema = z.object({ experiments: z.array(experimentSchema) });

const distributionSchema = z.object({
  min: z.number(),
  p5: z.number(),
  p25: z.number(),
  median: z.number(),
  p75: z.number(),
  p95: z.number(),
  max: z.number(),
  mean: z.number(),
  /** Half width of the 95% confidence interval of the mean. */
  ci95: z.number(),
});

const variantFields = {
  graphId: z.string(),
  algorithm: algorithmIdSchema,
  heuristic: heuristicSchema.optional(),
  weight: z.number().optional(),
  landmarks: z.int().optional(),
};

export const summaryRowSchema = z.object({
  ...variantFields,
  count: z.int(),
  found: z.int(),
  /** Share of the found paths whose cost is the optimum. */
  optimalShare: z.number(),
  timeMs: distributionSchema,
  expanded: distributionSchema,
  /** Median cells or edges looked at. */
  scanned: z.number(),
  suboptimality: z.object({ mean: z.number(), median: z.number(), max: z.number() }).nullable(),
  /** Median over the runs of time / expanded vertices: the cost of one step of the search. */
  nsPerExpanded: z.number().nullable(),
});

/** Medians of the pairs whose Dijkstra rank lies in `[rank, 2 * rank)`. */
export const rankRowSchema = z.object({
  ...variantFields,
  rank: z.int(),
  count: z.int(),
  timeMs: z.number(),
  expanded: z.number(),
});

export const summarySchema = z.object({
  rows: z.array(summaryRowSchema),
  ranks: z.array(rankRowSchema),
});

export const runsQuerySchema = z.object({
  graphId: graphIdSchema.optional(),
  algorithm: algorithmIdSchema.optional(),
  limit: z.coerce.number().int().min(1).max(10_000).default(100),
  offset: z.coerce.number().int().nonnegative().default(0),
});

export const runSchema = z.object({
  ...variantFields,
  seq: z.int(),
  source: z.int(),
  target: z.int(),
  crowDistanceM: z.number(),
  dijkstraRank: z.int().nullable(),
  optimalCost: z.number().nullable(),
  timeMs: z.number(),
  expanded: z.int(),
  cost: z.number().nullable(),
  suboptimality: z.number().nullable(),
  found: z.boolean(),
});

export const runsResponseSchema = z.object({ total: z.int(), runs: z.array(runSchema) });

export type Experiment = z.infer<typeof experimentSchema>;
export type Distribution = z.infer<typeof distributionSchema>;
export type SummaryRow = z.infer<typeof summaryRowSchema>;
export type RankRow = z.infer<typeof rankRowSchema>;
export type ExperimentSummary = z.infer<typeof summarySchema>;
export type ExperimentRun = z.infer<typeof runSchema>;
export type RunsQuery = z.input<typeof runsQuerySchema>;
