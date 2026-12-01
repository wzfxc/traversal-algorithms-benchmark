import type { GraphMeta } from '@pathfinding/graph/node';
import { parseGridId, type PlannedGraph } from '@pathfinding/shared';
import { PrismaPg } from '@prisma/adapter-pg';

import { PrismaClient } from './generated/prisma/client';

export type Database = PrismaClient;

export function createDatabase(url: string): Database {
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString: url, connectionTimeoutMillis: 3000 }),
  });
}

/** The row of a generated grid, which experiment results refer to like to any graph. */
export async function syncGrid(db: Database, planned: PlannedGraph): Promise<void> {
  const { width, height } = parseGridId(planned.id)!;
  const row = {
    kind: 'grid' as const,
    nameUk: planned.id,
    nodes: planned.nodes,
    edges: planned.edges,
    bbox: [0, 0, width, height],
    centerLat: height / 2,
    centerLon: width / 2,
    fileSha256: planned.fileSha256,
    builtAt: new Date(),
    partial: false,
    partialReason: null,
  };
  await db.graph.upsert({
    where: { id: planned.id },
    create: { id: planned.id, ...row },
    update: row,
  });
}

/**
 * Bring the `graphs` table up to date with the metadata files. Rows of graphs whose files are
 * gone are kept, because stored experiment results refer to them; their ids are returned.
 */
export async function syncGraphs(
  db: Database,
  graphs: readonly GraphMeta[],
): Promise<{ missing: string[] }> {
  for (const meta of graphs) {
    const row = {
      kind: meta.kind,
      nameUk: meta.name_uk,
      nodes: meta.nodes,
      edges: meta.edges,
      bbox: meta.bbox,
      centerLat: meta.center.lat,
      centerLon: meta.center.lon,
      fileSha256: meta.file_sha256,
      builtAt: new Date(meta.built_at),
      partial: meta.partial,
      partialReason: meta.partial_reason,
    };
    await db.graph.upsert({ where: { id: meta.id }, create: { id: meta.id, ...row }, update: row });
  }
  const known = new Set(graphs.map((g) => g.id));
  // Grids of experiments are generated and never have files.
  const rows = await db.graph.findMany({ where: { kind: { not: 'grid' } }, select: { id: true } });
  return { missing: rows.map((r) => r.id).filter((id) => !known.has(id)) };
}
