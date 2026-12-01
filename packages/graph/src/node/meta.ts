/** The `<id>.meta.json` files that describe the built graphs. */
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { GRAPH_KINDS } from '@pathfinding/shared';
import { z } from 'zod';

const SUFFIX = '.meta.json';

const metaSchema = z.object({
  id: z.string(),
  kind: z.enum(GRAPH_KINDS),
  name_uk: z.string(),
  nodes: z.int(),
  edges: z.int(),
  bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  center: z.object({ lat: z.number(), lon: z.number() }),
  area_km2: z.number(),
  max_speed_mps: z.number(),
  file_size: z.int(),
  file_sha256: z.string(),
  built_at: z.string(),
  partial: z.boolean(),
  partial_reason: z.string().nullable(),
  connectivity: z.object({ kept_length_share: z.number() }),
  anchors: z.array(
    z.object({
      name_uk: z.string(),
      population: z.int().nullable(),
      vertex: z.int(),
      /** The administrative centre of an oblast (or Kyiv); absent in graphs built before the flag. */
      oblast_centre: z.boolean().default(false),
    }),
  ),
});

export type GraphMeta = z.infer<typeof metaSchema>;

export interface GraphMetaFiles {
  graphs: GraphMeta[];
  /** Files that could not be used, with the reason. */
  problems: string[];
}

export async function readGraphMetas(directory: string): Promise<GraphMetaFiles> {
  const graphs: GraphMeta[] = [];
  const problems: string[] = [];
  for (const file of await readdir(directory)) {
    if (!file.endsWith(SUFFIX)) continue;
    try {
      const meta = metaSchema.parse(JSON.parse(await readFile(join(directory, file), 'utf8')));
      if (`${meta.id}${SUFFIX}` !== file) throw new Error(`id "${meta.id}" differs from name`);
      graphs.push(meta);
    } catch (error) {
      problems.push(`${file}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { graphs, problems };
}
