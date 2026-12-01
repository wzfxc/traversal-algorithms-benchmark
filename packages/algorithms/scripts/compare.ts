/**
 * Quick comparison of the algorithms on one road graph:
 *
 *     pnpm search:compare chernivtsi [pairs] [length|time]
 *
 * A sanity check for development, not the benchmark of stage 7: one process, no isolation.
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadGraph } from '@pathfinding/graph/node';
import { mulberry32, type AlgorithmId, type Metric, type SearchOptions } from '@pathfinding/shared';

import { ALGORITHMS, SearchWorkspace } from '../src';

const [id = 'chernivtsi', pairsArgument = '100', metricArgument = 'length'] = process.argv.slice(2);
const metric = metricArgument as Metric;
const REPEATS = 5;
const WARMUP = 20;

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
const directory = resolve(repoRoot, process.env.GRAPHS_DIR ?? 'data/graphs');
const graph = await loadGraph(resolve(directory, `${id}.bin`));
const workspace = new SearchWorkspace(graph.n);
const random = mulberry32(42);
const vertex = () => Math.floor(random() * graph.n);
const pairs = Array.from({ length: Number(pairsArgument) }, () => [vertex(), vertex()] as const);

const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1]!;

function measure(algorithm: AlgorithmId, options: SearchOptions) {
  const { search } = ALGORITHMS[algorithm];
  for (const [s, t] of pairs.slice(0, WARMUP)) search(graph, s, t, options, workspace);
  const runs = pairs.map(([s, t]) => {
    const times: number[] = [];
    let result = search(graph, s, t, options, workspace);
    for (let i = 0; i < REPEATS; i++) {
      const started = process.hrtime.bigint();
      result = search(graph, s, t, options, workspace);
      times.push(Number(process.hrtime.bigint() - started) / 1e6);
    }
    return { time: median(times), cost: result.cost, expanded: result.stats.expanded };
  });
  return {
    ms: median(runs.map((r) => r.time)),
    expanded: median(runs.map((r) => r.expanded)),
    costs: runs.map((r) => r.cost),
  };
}

console.log(`${id}: N = ${graph.n}, M = ${graph.m}, ${pairs.length} pairs, metric ${metric}\n`);
const reference = measure('dijkstra', { metric });

const variants: [string, AlgorithmId, Partial<SearchOptions>][] = [
  ['dijkstra', 'dijkstra', {}],
  ['astar haversine', 'astar', {}],
  ['astar equirectangular', 'astar', { heuristic: 'equirectangular' }],
  ['wastar 1.5', 'wastar', { weight: 1.5 }],
  ['greedy', 'greedy', {}],
  ['bfs', 'bfs', {}],
  ['dfs', 'dfs', {}],
];
const rows = variants.map(([label, algorithm, extra]) => {
  const options = { metric, ...extra };
  const result = label === 'dijkstra' ? reference : measure(algorithm, options);
  const ratios = result.costs.map((c, i) =>
    reference.costs[i]! > 0 ? c / reference.costs[i]! : 1,
  );
  const worst = Math.max(...ratios);
  if (ALGORITHMS[algorithm].isOptimal(graph, options) && worst > 1 + 1e-9) {
    throw new Error(`${label} should be optimal but is ${worst} times Dijkstra`);
  }
  return {
    algorithm: label,
    'median ms': Number(result.ms.toFixed(3)),
    'median expanded': result.expanded,
    'optimal paths %': Math.round(
      (100 * ratios.filter((r) => r <= 1 + 1e-9).length) / ratios.length,
    ),
    'mean cost / optimum': Number((ratios.reduce((a, b) => a + b) / ratios.length).toFixed(5)),
    'worst cost / optimum': Number(worst.toFixed(5)),
  };
});
console.table(rows);

console.log('Cost of tracing (median ms):');
console.table(
  (['dijkstra', 'astar'] as const).map((algorithm) => {
    const ms = (trace: SearchOptions['trace']) =>
      Number(measure(algorithm, { metric, trace }).ms.toFixed(3));
    return { algorithm, none: ms('none'), sampled: ms('sampled'), full: ms('full') };
  }),
);
