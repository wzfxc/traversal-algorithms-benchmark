import type { AlgorithmId } from './search';

/** Names of the algorithms; they are the same in every language. */
export const ALGORITHM_NAMES: Readonly<Record<AlgorithmId, string>> = {
  bfs: 'BFS',
  dfs: 'DFS',
  dijkstra: 'Dijkstra',
  greedy: 'Greedy Best-First',
  astar: 'A*',
  wastar: 'Weighted A*',
};

/**
 * One color per algorithm everywhere in the application, from the Okabe-Ito palette, which stays
 * distinguishable with the common forms of color blindness.
 */
export const ALGORITHM_COLORS: Readonly<Record<AlgorithmId, string>> = {
  bfs: '#E69F00',
  dfs: '#CC79A7',
  dijkstra: '#0072B2',
  greedy: '#D55E00',
  astar: '#009E73',
  wastar: '#56B4E9',
};
