/** The graphs available in GRAPHS_DIR, read from their `<id>.meta.json` files. */
import { join } from 'node:path';

import { readGraphMetas, type GraphMeta } from '@pathfinding/graph/node';
import { GRAPH_KINDS, type GraphSummary } from '@pathfinding/shared';

import { HttpError } from './errors';

export type { GraphMeta };

export class Catalog {
  private constructor(
    readonly directory: string,
    private readonly graphs: ReadonlyMap<string, GraphMeta>,
    /** Files that could not be used, with the reason. */
    readonly problems: readonly string[],
  ) {}

  static async read(directory: string): Promise<Catalog> {
    const { graphs, problems } = await readGraphMetas(directory);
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
