/** The graphs available in GRAPHS_DIR, read from their `<id>.meta.json` files. */
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { GRAPH_KINDS, type GraphSummary } from '@pathfinding/shared';
import { z } from 'zod';

import { HttpError } from './errors';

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
    z.object({ name_uk: z.string(), population: z.int().nullable(), vertex: z.int() }),
  ),
});

export type GraphMeta = z.infer<typeof metaSchema>;

export class Catalog {
  private constructor(
    readonly directory: string,
    private readonly graphs: ReadonlyMap<string, GraphMeta>,
    /** Files that could not be used, with the reason. */
    readonly problems: readonly string[],
  ) {}

  static async read(directory: string): Promise<Catalog> {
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
    graphs.sort(
      (a, b) =>
        GRAPH_KINDS.indexOf(a.kind) - GRAPH_KINDS.indexOf(b.kind) ||
        a.name_uk.localeCompare(b.name_uk, 'uk'),
    );
    return new Catalog(directory, new Map(graphs.map((g) => [g.id, g])), problems);
  }

  list(): GraphMeta[] {
    return [...this.graphs.values()];
  }

  get(id: string): GraphMeta {
    const meta = this.graphs.get(id);
    if (!meta) throw new HttpError(404, 'graph_not_found', `Unknown graph "${id}"`);
    return meta;
  }

  path(meta: GraphMeta): string {
    return join(this.directory, `${meta.id}.bin`);
  }
}

export function summaryOf(meta: GraphMeta): GraphSummary {
  return {
    id: meta.id,
    kind: meta.kind,
    name: meta.name_uk,
    nodes: meta.nodes,
    edges: meta.edges,
    bbox: meta.bbox,
    center: meta.center,
    areaKm2: meta.area_km2,
    partial: meta.partial,
    partialReason: meta.partial_reason,
    keptRoadShare: meta.connectivity.kept_length_share,
  };
}
