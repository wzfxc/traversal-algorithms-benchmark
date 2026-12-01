/** Experiments in the database. The queue of the online ones is this table itself. */
import { ConfigError, type ExperimentStore, type Pair } from '@pathfinding/experiments';
import {
  environmentSchema,
  storedConfigSchema,
  type Experiment,
  type StoredConfig,
} from '@pathfinding/shared';

import type { Database } from './client';
import type { Experiment as Row } from './generated/prisma/client';

type Source = Experiment['source'];

/** Plain JSON without `undefined` values. */
const json = <T>(value: T) => JSON.parse(JSON.stringify(value)) as object;

/** JSON with sorted keys: PostgreSQL does not keep the order of the keys of `jsonb`. */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v,
  );

export async function createExperiment(
  db: Pick<Database, 'experiment'>,
  source: Source,
  config: StoredConfig,
): Promise<number> {
  const { id } = await db.experiment.create({
    data: { name: config.name, source, config: json(config), environment: { sessions: [] } },
    select: { id: true },
  });
  return id;
}

/**
 * Add an experiment to the online queue unless `limit` are already waiting or running, in which
 * case `undefined` is returned. A lock held for the transaction makes simultaneous requests take
 * turns, so that they cannot all pass the check before any of them is counted.
 */
export function queueExperiment(
  db: Database,
  config: StoredConfig,
  limit: number,
): Promise<number | undefined> {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('experiment-queue'))`;
    const waiting = await tx.experiment.count({
      where: { source: 'web', status: { in: ['queued', 'running'] } },
    });
    return waiting < limit ? createExperiment(tx, 'web', config) : undefined;
  });
}

/** The newest experiment with exactly this configuration, to continue it. */
export async function findExperiment(
  db: Database,
  source: Source,
  config: StoredConfig,
): Promise<{ id: number; status: Experiment['status'] } | undefined> {
  const rows = await db.experiment.findMany({
    where: { source, name: config.name },
    orderBy: { id: 'desc' },
  });
  const wanted = canonical(json(config));
  const row = rows.find((r) => canonical(r.config) === wanted);
  return row && { id: row.id, status: row.status };
}

export function sessionsOf(row: Pick<Row, 'environment'>): Experiment['sessions'] {
  const parsed = environmentSchema
    .array()
    .safeParse((row.environment as { sessions?: unknown } | null)?.sessions);
  return parsed.success ? parsed.data : [];
}

async function present(db: Database, rows: Row[]): Promise<Experiment[]> {
  const counts = await db.queryPair.groupBy({
    by: ['experimentId'],
    where: { experimentId: { in: rows.map((r) => r.id) } },
    _count: true,
  });
  const done = new Map(counts.map((c) => [c.experimentId, c._count]));
  return rows.map((row) => {
    const config = storedConfigSchema.parse(row.config);
    return {
      id: row.id,
      name: row.name,
      source: row.source,
      status: row.status,
      config,
      sessions: sessionsOf(row),
      powerChanged: row.powerChanged,
      archived: row.archived,
      createdAt: row.createdAt.toISOString(),
      finishedAt: row.finishedAt?.toISOString() ?? null,
      error: row.error,
      progress: {
        done: done.get(row.id) ?? 0,
        total: config.plan.graphs.reduce((sum, g) => sum + g.pairs, 0),
      },
    };
  });
}

/** Newest first. */
export async function listExperiments(db: Database): Promise<Experiment[]> {
  return present(db, await db.experiment.findMany({ orderBy: { id: 'desc' } }));
}

/** Mark experiments as service series (or bring them back); returns how many exist. */
export async function setArchived(db: Database, ids: number[], archived: boolean): Promise<number> {
  const { count } = await db.experiment.updateMany({
    where: { id: { in: ids } },
    data: { archived },
  });
  return count;
}

export async function readExperiment(db: Database, id: number): Promise<Experiment | undefined> {
  const row = await db.experiment.findUnique({ where: { id } });
  return row ? (await present(db, [row]))[0] : undefined;
}

/**
 * Point a planned experiment at the pairs of the one its `pairsFrom` names: the newest complete
 * one of that name, which must have measured the same graph files.
 */
export async function resolvePairsFrom(db: Database, config: StoredConfig): Promise<StoredConfig> {
  const name = config.pairsFrom;
  if (name === undefined) return config;
  const row = await db.experiment.findFirst({
    where: { name, status: 'done' },
    orderBy: { id: 'desc' },
  });
  if (!row) throw new ConfigError(`pairsFrom: no complete experiment named "${name}"`);
  const source = storedConfigSchema.parse(row.config);
  for (const graph of config.plan.graphs) {
    const other = source.plan.graphs.find((g) => g.id === graph.id);
    if (!other || other.fileSha256 !== graph.fileSha256 || other.pairs < graph.pairs) {
      throw new ConfigError(
        `pairsFrom: experiment ${row.id} has no ${graph.pairs} pairs of this "${graph.id}" graph`,
      );
    }
  }
  return { ...config, plan: { ...config.plan, pairsExperimentId: row.id } };
}

/** The queries of an experiment on one graph. Their Dijkstra ranks depend on its metric. */
export async function readPairs(db: Database, experimentId: number, graphId: string) {
  const rows: Pair[] = await db.queryPair.findMany({
    where: { experimentId, graphId },
    select: { seq: true, source: true, target: true },
    orderBy: { seq: 'asc' },
  });
  return rows;
}

export function pairStore(db: Database, experimentId: number): ExperimentStore {
  return {
    async finishedPairs(graphId) {
      const rows = await db.queryPair.findMany({
        where: { experimentId, graphId },
        select: { seq: true },
      });
      return new Set(rows.map((r) => r.seq));
    },
    // A nested create is one transaction: a pair is saved with all its runs or not at all.
    async savePair(graphId, pair, runs) {
      await db.queryPair.create({
        data: {
          experimentId,
          graphId,
          ...pair,
          runs: { create: runs.map((run) => ({ ...run, options: json(run.options) })) },
        },
        select: { id: true },
      });
    },
  };
}
