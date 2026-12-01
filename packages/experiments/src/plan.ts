/** Turn a configuration into what will be measured, rejecting what cannot be. */
import { ALGORITHMS, DEFAULT_WEIGHT, HEURISTICS } from '@pathfinding/algorithms';
import type { GraphMeta } from '@pathfinding/graph/node';
import {
  ALGORITHM_GRAPHS,
  DEFAULT_LANDMARKS,
  defaultPairs,
  variantLabel,
  type ExperimentConfig,
  type PlannedGraph,
  type StoredConfig,
  type Variant,
} from '@pathfinding/shared';

import { ranksOf } from './pairs';

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

/** Make the options explicit, so that stored results say how they were obtained. */
function normalize(variant: Variant): Variant {
  const { usesHeuristic, usesWeight } = ALGORITHMS[variant.algorithm];
  if (!ALGORITHM_GRAPHS[variant.algorithm].includes('road')) {
    throw new ConfigError(`"${variant.algorithm}" runs on grids only`);
  }
  const heuristic = usesHeuristic ? (variant.heuristic ?? 'haversine') : undefined;
  if (heuristic && HEURISTICS[heuristic].on === 'grid') {
    throw new ConfigError(`Heuristic "${heuristic}" does not fit road graphs`);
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
  const algorithms = config.algorithms.map(normalize);
  const labels = algorithms.map(variantLabel);
  const repeated = labels.find((label, i) => labels.indexOf(label) !== i);
  if (repeated) throw new ConfigError(`"${repeated}" is listed twice`);
  if (new Set(config.graphs).size !== config.graphs.length) {
    throw new ConfigError('A graph is listed twice');
  }

  const graphs: PlannedGraph[] = [];
  const skippedPartial: string[] = [];
  for (const id of config.graphs) {
    const meta = metas.find((m) => m.id === id);
    if (!meta) throw new ConfigError(`Unknown graph "${id}"`);
    if (meta.partial && !config.includePartial) {
      skippedPartial.push(id);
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
