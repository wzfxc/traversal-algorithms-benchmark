/** Turn a configuration into what will be measured, rejecting what cannot be. */
import { ALGORITHMS, DEFAULT_WEIGHT, HEURISTICS } from '@pathfinding/algorithms';
import type { GraphMeta } from '@pathfinding/graph/node';
import {
  ALGORITHM_GRAPHS,
  DEFAULT_LANDMARKS,
  defaultPairs,
  isGridId,
  variantLabel,
  type ExperimentConfig,
  type PlannedGraph,
  type StoredConfig,
  type Variant,
} from '@pathfinding/shared';

import { buildGridGraph } from './grids';
import { anchorPairs, ranksOf } from './pairs';

/** Change it if the generators come to produce other grids from the same names. */
const GRID_VERSION = 'grid-v1';

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

/** Make the options explicit, so that stored results say how they were obtained. */
function normalize(variant: Variant, on: 'road' | 'grid'): Variant {
  const { usesHeuristic, usesWeight } = ALGORITHMS[variant.algorithm];
  if (!ALGORITHM_GRAPHS[variant.algorithm].includes(on)) {
    throw new ConfigError(`"${variant.algorithm}" does not run on ${on} graphs`);
  }
  const usual = on === 'grid' ? 'octile' : 'haversine';
  const heuristic = usesHeuristic ? (variant.heuristic ?? usual) : undefined;
  const wrong = on === 'grid' ? 'map' : 'grid';
  if (heuristic && HEURISTICS[heuristic].on === wrong) {
    throw new ConfigError(`Heuristic "${heuristic}" does not fit ${on} graphs`);
  }
  return {
    algorithm: variant.algorithm,
    ...(heuristic && { heuristic }),
    ...(usesWeight && { weight: variant.weight ?? DEFAULT_WEIGHT }),
    ...(variant.algorithm === 'alt' && { landmarks: variant.landmarks ?? DEFAULT_LANDMARKS }),
  };
}

export function planExperiment(
  config: ExperimentConfig,
  metas: readonly GraphMeta[],
): StoredConfig {
  const grids = config.graphs.filter(isGridId).length;
  if (grids > 0) {
    if (grids < config.graphs.length) throw new ConfigError('Grids and roads cannot be mixed');
    if (config.metric !== 'length') throw new ConfigError('A grid has only the "length" metric');
    if (config.sampling !== 'random') throw new ConfigError('Grids have random pairs only');
  }
  const on = grids > 0 ? 'grid' : 'road';
  const algorithms = config.algorithms.map((variant) => normalize(variant, on));
  const labels = algorithms.map(variantLabel);
  const repeated = labels.find((label, i) => labels.indexOf(label) !== i);
  if (repeated) throw new ConfigError(`"${repeated}" is listed twice`);
  if (new Set(config.graphs).size !== config.graphs.length) {
    throw new ConfigError('A graph is listed twice');
  }

  const graphs: PlannedGraph[] = [];
  const skippedPartial: string[] = [];
  for (const id of config.graphs) {
    if (isGridId(id)) {
      const grid = buildGridGraph(id);
      graphs.push({
        id,
        kind: 'grid',
        nodes: grid.n,
        edges: grid.m,
        pairs: config.pairs ?? defaultPairs('grid'),
        // The name and the version of the generators determine the grid.
        fileSha256: `${GRID_VERSION}:${id}`,
      });
      continue;
    }
    const meta = metas.find((m) => m.id === id);
    if (!meta) throw new ConfigError(`Unknown graph "${id}"`);
    if (meta.partial && !config.includePartial) {
      skippedPartial.push(id);
      continue;
    }
    if (config.sampling === 'anchors') {
      const anchors = [...new Set(meta.anchors.map((a) => a.vertex))];
      const centres = [
        ...new Set(meta.anchors.filter((a) => a.oblast_centre).map((a) => a.vertex)),
      ];
      const count = anchorPairs(anchors).length;
      if (count === 0) throw new ConfigError(`"${id}" has no pair of towns`);
      graphs.push({
        id,
        kind: meta.kind,
        nodes: meta.nodes,
        edges: meta.edges,
        pairs: count,
        fileSha256: meta.file_sha256,
        anchors,
        ...(centres.length > 1 && { centres }),
      });
      continue;
    }
    const count = config.pairs ?? defaultPairs(meta.kind);
    graphs.push({
      id,
      kind: meta.kind,
      nodes: meta.nodes,
      edges: meta.edges,
      pairs: config.sampling === 'rank' ? count * ranksOf(meta.nodes).length : count,
      fileSha256: meta.file_sha256,
    });
  }
  if (graphs.length === 0) {
    throw new ConfigError('No graphs to measure: partial ones need `includePartial: true`');
  }
  return { ...config, algorithms, plan: { graphs, skippedPartial } };
}
