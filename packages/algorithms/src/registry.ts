import type { Graph } from '@pathfinding/graph';
import { ALGORITHM_NAMES, type AlgorithmId, type SearchOptions } from '@pathfinding/shared';

import { alt } from './alt';
import { astar } from './astar';
import { biastar } from './biastar';
import { bidijkstra } from './bidijkstra';
import { bfs } from './bfs';
import { dfs } from './dfs';
import { dijkstra } from './dijkstra';
import { greedy } from './greedy';
import { defaultHeuristic, isAdmissible } from './heuristics';
import { fitsJps, jps } from './jps';
import type { PathfindingAlgorithm } from './query';
import { DEFAULT_WEIGHT, wastar } from './wastar';

export interface AlgorithmDescriptor {
  id: AlgorithmId;
  /** Technical name; descriptions for the interface live in its dictionary. */
  name: string;
  search: PathfindingAlgorithm;
  usesHeuristic: boolean;
  usesWeight: boolean;
  /** Whether the cost of the found path is guaranteed to be minimal for these options. */
  isOptimal(graph: Graph, options: SearchOptions): boolean;
  /** Whether the algorithm can run on this graph at all. */
  supports(graph: Graph): boolean;
}

const admissible = (graph: Graph, options: SearchOptions) =>
  isAdmissible(graph, options.heuristic ?? defaultHeuristic(graph));

const never = () => false;
const transposed = (graph: Graph) => graph.reverse !== undefined;

function describe(
  id: AlgorithmId,
  search: PathfindingAlgorithm,
  properties: Partial<AlgorithmDescriptor> = {},
): AlgorithmDescriptor {
  return {
    id,
    name: ALGORITHM_NAMES[id],
    search,
    usesHeuristic: false,
    usesWeight: false,
    isOptimal: never,
    supports: () => true,
    ...properties,
  };
}

export const ALGORITHMS: Readonly<Record<AlgorithmId, AlgorithmDescriptor>> = {
  // Optimal in the number of edges only.
  bfs: describe('bfs', bfs),
  dfs: describe('dfs', dfs),
  dijkstra: describe('dijkstra', dijkstra, { isOptimal: () => true }),
  greedy: describe('greedy', greedy, { usesHeuristic: true }),
  astar: describe('astar', astar, { usesHeuristic: true, isOptimal: admissible }),
  wastar: describe('wastar', wastar, {
    usesHeuristic: true,
    usesWeight: true,
    isOptimal: (graph, options) =>
      (options.weight ?? DEFAULT_WEIGHT) === 1 && admissible(graph, options),
  }),
  bidijkstra: describe('bidijkstra', bidijkstra, { isOptimal: () => true, supports: transposed }),
  biastar: describe('biastar', biastar, {
    usesHeuristic: true,
    isOptimal: admissible,
    supports: transposed,
  }),
  alt: describe('alt', alt, { isOptimal: () => true }),
  jps: describe('jps', jps, { usesHeuristic: true, isOptimal: admissible, supports: fitsJps }),
};
