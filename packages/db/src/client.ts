import type { GraphMeta } from '@pathfinding/graph/node';
import { PrismaPg } from '@prisma/adapter-pg';

import { PrismaClient } from './generated/prisma/client';

export type Database = PrismaClient;

export function createDatabase(url: string): Database {
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString: url, connectionTimeoutMillis: 3000 }),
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
  const rows = await db.graph.findMany({ select: { id: true } });
  return { missing: rows.map((r) => r.id).filter((id) => !known.has(id)) };
}
