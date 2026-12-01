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

/** Algorithms that work alike; their colors are shades of one hue. */
export const ALGORITHM_FAMILIES = {
  dijkstra: ['dijkstra', 'bidijkstra'],
  astar: ['astar', 'wastar', 'biastar', 'greedy', 'jps'],
  alt: ['alt'],
  blind: ['bfs', 'dfs'],
} as const satisfies Record<string, readonly AlgorithmId[]>;

/**
 * One color per algorithm everywhere in the application, grouped by family: blue for Dijkstra,
 * green for A*, purple for ALT, orange for BFS and DFS. Shades of one family are not reliably
 * told apart, so charts also give every algorithm its own marker and name every series.
 */
export const ALGORITHM_COLORS: Readonly<Record<AlgorithmId, string>> = {
  dijkstra: '#0072B2',
  bidijkstra: '#56B4E9',
  astar: '#009E73',
  wastar: '#6CC36C',
  biastar: '#2E7D32',
  greedy: '#9A9A00',
  jps: '#00A5A5',
  alt: '#8E44AD',
  bfs: '#E69F00',
  dfs: '#D55E00',
};
