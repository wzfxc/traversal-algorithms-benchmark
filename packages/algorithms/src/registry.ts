import type { Graph } from '@pathfinding/graph';
import type { AlgorithmId, SearchOptions } from '@pathfinding/shared';

import { astar } from './astar';
import { bfs } from './bfs';
import { dfs } from './dfs';
import { dijkstra } from './dijkstra';
import { greedy } from './greedy';
import { defaultHeuristic, isAdmissible } from './heuristics';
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
}

const admissible = (graph: Graph, options: SearchOptions) =>
  isAdmissible(graph, options.heuristic ?? defaultHeuristic(graph));

const never = () => false;

function describe(
  id: AlgorithmId,
  name: string,
  search: PathfindingAlgorithm,
  properties: Partial<AlgorithmDescriptor> = {},
): AlgorithmDescriptor {
  return {
    id,
    name,
    search,
    usesHeuristic: false,
    usesWeight: false,
    isOptimal: never,
    ...properties,
  };
}

export const ALGORITHMS: Readonly<Record<AlgorithmId, AlgorithmDescriptor>> = {
  // Optimal in the number of edges only.
  bfs: describe('bfs', 'BFS', bfs),
  dfs: describe('dfs', 'DFS', dfs),
  dijkstra: describe('dijkstra', 'Dijkstra', dijkstra, { isOptimal: () => true }),
  greedy: describe('greedy', 'Greedy Best-First', greedy, { usesHeuristic: true }),
  astar: describe('astar', 'A*', astar, { usesHeuristic: true, isOptimal: admissible }),
  wastar: describe('wastar', 'Weighted A*', wastar, {
    usesHeuristic: true,
    usesWeight: true,
    isOptimal: (graph, options) =>
      (options.weight ?? DEFAULT_WEIGHT) === 1 && admissible(graph, options),
  }),
};
