/** Aggregates and raw rows of an experiment. */
import { csvHeader, csvLine } from '@pathfinding/experiments';
import {
  COST_TOLERANCE,
  type Distribution,
  type ExperimentRun,
  type ExperimentSummary,
  type RunsQuery,
  type StoredConfig,
  type Variant,
} from '@pathfinding/shared';

import type { Database } from './client';
import { Prisma } from './generated/prisma/client';

type Options = {
  metric: string;
  heuristic?: Variant['heuristic'];
  weight?: number;
  landmarks?: number;
};

interface Group {
  graph_id: string;
  algorithm: Variant['algorithm'];
  options: Options;
}

const variantOf = ({ graph_id, algorithm, options }: Group) => ({
  graphId: graph_id,
  algorithm,
  heuristic: options.heuristic,
  weight: options.weight,
  landmarks: options.landmarks,
});

const QUANTILES = Prisma.raw('ARRAY[0, 0.05, 0.25, 0.5, 0.75, 0.95, 1]');

function distribution(q: number[], mean: number, sd: number | null, count: number): Distribution {
  const [min, p5, p25, median, p75, p95, max] = q as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  // Normal approximation: experiments have hundreds of pairs.
  const ci95 = count > 1 ? (1.96 * (sd ?? 0)) / Math.sqrt(count) : 0;
  return { min, p5, p25, median, p75, p95, max, mean, ci95 };
}

/**
 * Aggregates over all pairs, or with `centres` only over the pairs whose both ends are the
 * centres listed for their graph in the plan (E7).
 */
export async function experimentSummary(
  db: Database,
  id: number,
  centres?: { graphId: string; vertices: number[] }[],
): Promise<ExperimentSummary> {
  const only = centres
    ? centres.length === 0
      ? Prisma.sql`AND false`
      : Prisma.sql`AND (${Prisma.join(
          centres.map(
            ({ graphId, vertices }) =>
              Prisma.sql`(q.graph_id = ${graphId} AND q.source = ANY(${vertices}::int[]) AND q.target = ANY(${vertices}::int[]))`,
          ),
          ' OR ',
        )})`
    : Prisma.empty;
  const rows = await db.$queryRaw<
    (Group & {
      count: number;
      found: number;
      optimal: number;
      time_q: number[];
      time_mean: number;
      time_sd: number | null;
      expanded_q: number[];
      expanded_mean: number;
      expanded_sd: number | null;
      scanned_median: number;
      sub_mean: number | null;
      sub_median: number | null;
      sub_max: number | null;
      ns_per_expanded: number | null;
    })[]
  >`
    SELECT q.graph_id, r.algorithm, r.options,
      count(*)::int AS count,
      count(*) FILTER (WHERE r.found)::int AS found,
      count(*) FILTER (WHERE r.suboptimality <= ${1 + COST_TOLERANCE}::float8)::int AS optimal,
      percentile_cont(${QUANTILES}) WITHIN GROUP (ORDER BY r.time_ms_median) AS time_q,
      avg(r.time_ms_median) AS time_mean,
      stddev_samp(r.time_ms_median) AS time_sd,
      percentile_cont(${QUANTILES}) WITHIN GROUP (ORDER BY r.expanded) AS expanded_q,
      avg(r.expanded)::float8 AS expanded_mean,
      stddev_samp(r.expanded)::float8 AS expanded_sd,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY r.scanned) AS scanned_median,
      avg(r.suboptimality) AS sub_mean,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY r.suboptimality) AS sub_median,
      max(r.suboptimality) AS sub_max,
      percentile_cont(0.5) WITHIN GROUP (
        ORDER BY r.time_ms_median * 1000000 / nullif(r.expanded, 0)
      ) AS ns_per_expanded
    FROM runs r JOIN query_pairs q ON q.id = r.pair_id
    WHERE q.experiment_id = ${id} ${only}
    GROUP BY q.graph_id, r.algorithm, r.options`;

  const ranks = await db.$queryRaw<
    (Group & { bucket: number; count: number; time_ms: number; expanded: number })[]
  >`
    SELECT q.graph_id, r.algorithm, r.options,
      floor(log(2, q.dijkstra_rank::numeric) + 0.000000001)::int AS bucket,
      count(*)::int AS count,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY r.time_ms_median) AS time_ms,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY r.expanded) AS expanded
    FROM runs r JOIN query_pairs q ON q.id = r.pair_id
    WHERE q.experiment_id = ${id} AND q.dijkstra_rank >= 1 ${only}
    GROUP BY q.graph_id, r.algorithm, r.options, bucket
    ORDER BY bucket`;

  return {
    rows: rows.map((r) => ({
      ...variantOf(r),
      count: r.count,
      found: r.found,
      optimalShare: r.found ? r.optimal / r.found : 0,
      timeMs: distribution(r.time_q, r.time_mean, r.time_sd, r.count),
      expanded: distribution(r.expanded_q, r.expanded_mean, r.expanded_sd, r.count),
      scanned: r.scanned_median,
      suboptimality:
        r.sub_mean === null ? null : { mean: r.sub_mean, median: r.sub_median!, max: r.sub_max! },
      nsPerExpanded: r.ns_per_expanded,
    })),
    ranks: ranks.map((r) => ({
      ...variantOf(r),
      rank: 2 ** r.bucket,
      count: r.count,
      timeMs: r.time_ms,
      expanded: r.expanded,
    })),
  };
}

export async function experimentRuns(
  db: Database,
  id: number,
  { graphId, algorithm, limit = 100, offset = 0 }: RunsQuery,
): Promise<{ total: number; runs: ExperimentRun[] }> {
  const where = { algorithm, pair: { experimentId: id, graphId } };
  const [total, rows] = await Promise.all([
    db.run.count({ where }),
    db.run.findMany({
      where,
      include: { pair: true },
      orderBy: [{ pairId: 'asc' }, { id: 'asc' }],
      take: Number(limit),
      skip: Number(offset),
    }),
  ]);
  return {
    total,
    runs: rows.map(({ pair, ...run }) => {
      const options = run.options as Options;
      return {
        graphId: pair.graphId,
        algorithm: run.algorithm as Variant['algorithm'],
        heuristic: options.heuristic,
        weight: options.weight,
        landmarks: options.landmarks,
        seq: pair.seq,
        source: pair.source,
        target: pair.target,
        crowDistanceM: pair.crowDistanceM,
        dijkstraRank: pair.dijkstraRank,
        optimalCost: pair.optimalCost,
        timeMs: run.timeMsMedian,
        expanded: run.expanded,
        cost: run.cost,
        suboptimality: run.suboptimality,
        found: run.found,
      };
    }),
  };
}

/** The CSV in chunks, a few hundred pairs at a time. */
export async function* experimentCsv(
  db: Database,
  id: number,
  config: StoredConfig,
): AsyncGenerator<string> {
  const nodes = new Map(config.plan.graphs.map((g) => [g.id, g.nodes]));
  yield csvHeader;
  let after = 0;
  for (;;) {
    const pairs = await db.queryPair.findMany({
      where: { experimentId: id, id: { gt: after } },
      include: { runs: { orderBy: { id: 'asc' } } },
      orderBy: { id: 'asc' },
      take: 500,
    });
    if (pairs.length === 0) return;
    after = pairs.at(-1)!.id;
    yield pairs
      .flatMap((pair) =>
        pair.runs.map((run) => {
          const options = run.options as Options;
          return csvLine({
            experiment_id: id,
            graph_id: pair.graphId,
            nodes: nodes.get(pair.graphId),
            seq: pair.seq,
            source: pair.source,
            target: pair.target,
            crow_distance_m: pair.crowDistanceM,
            dijkstra_rank: pair.dijkstraRank,
            optimal_cost: pair.optimalCost,
            algorithm: run.algorithm,
            metric: options.metric,
            heuristic: options.heuristic,
            weight: options.weight,
            landmarks: options.landmarks,
            time_ms_median: run.timeMsMedian,
            time_ms_samples: run.timeMsSamples,
            expanded: run.expanded,
            relaxed: run.relaxed,
            scanned: run.scanned,
            max_frontier: run.maxFrontier,
            cost: run.cost,
            path_nodes: run.pathNodes,
            path_length_m: run.pathLengthM,
            path_time_s: run.pathTimeS,
            suboptimality: run.suboptimality,
            found: run.found,
          });
        }),
      )
      .join('');
  }
}
