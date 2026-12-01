import type { AlgorithmId } from './search';

/** Names of the algorithms; they are the same in every language. */
export const ALGORITHM_NAMES: Readonly<Record<AlgorithmId, string>> = {
  bfs: 'BFS',
  dfs: 'DFS',
  dijkstra: 'Dijkstra',
  greedy: 'Greedy Best-First',
  astar: 'A*',
  wastar: 'Weighted A*',
  bidijkstra: 'Bidirectional Dijkstra',
  biastar: 'Bidirectional A*',
  alt: 'ALT',
  jps: 'Jump Point Search',
};

/**
 * One color per algorithm everywhere in the application. The first six are from the Okabe-Ito
 * palette. Ten colors cannot all be told apart reliably, so charts also name every series and
 * vary markers; the application compares at most four algorithms at once.
 */
export const ALGORITHM_COLORS: Readonly<Record<AlgorithmId, string>> = {
  bfs: '#E69F00',
  dfs: '#CC79A7',
  dijkstra: '#0072B2',
  greedy: '#D55E00',
  astar: '#009E73',
  wastar: '#56B4E9',
  bidijkstra: '#785EF0',
  biastar: '#1B9E9E',
  alt: '#A50F15',
  jps: '#8C8C00',
};
