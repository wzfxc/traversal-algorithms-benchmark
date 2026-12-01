/**
 * `pnpm bench final`: every final run of the thesis, one after another (stage 10).
 *
 * The steps are listed in `experiments/final.yaml`. The command may be started again after an
 * interruption: a finished experiment is skipped by `run`, an unfinished one continues from its
 * last pair, and preprocessing steps are cheap to repeat. Before the first step comes a warm-up
 * run, which is measured and archived: the first run after a pause is slower in every algorithm
 * (docs/measurements/isolation.md).
 *
 * `--list` prints the plan with an estimate of the time of every step and measures nothing. The
 * estimate extrapolates the mean time of a query of each algorithm from the newest complete E1
 * by a power law of the number of vertices, so it is rough, and worst for graphs far larger than
 * the oblasts E1 had (the whole country).
 */
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';

import { experimentSummary, listExperiments, setArchived, type Database } from '@pathfinding/db';
import { ConfigError, planExperiment } from '@pathfinding/experiments';
import { readGraphMetas, type GraphMeta } from '@pathfinding/graph/node';
import { LANDMARK_STRATEGIES, type AlgorithmId, type StoredConfig } from '@pathfinding/shared';
import { resolve } from 'node:path';
import { parse } from 'yaml';
import { z } from 'zod';

import { readConfigFile, readOptions } from './config';
import { preprocess } from './preprocess';

const stepSchema = z.union([
  z.strictObject({ run: z.string() }),
  z.strictObject({
    preprocess: z.strictObject({
      graphs: z.array(z.string()).min(1),
      landmarks: z.array(z.int().min(1).max(64)).min(1),
      strategy: z.enum(LANDMARK_STRATEGIES).optional(),
      repeats: z.int().min(1).max(20).optional(),
    }),
  }),
]);

const fileSchema = z.strictObject({
  warmup: z.string().optional(),
  steps: z.array(stepSchema).min(1),
});

type Step = z.infer<typeof stepSchema>;

/** Starts the run of one configuration file; resolves to the experiment it ran. */
export type RunConfig = (args: string[]) => Promise<number | undefined>;

/** `time = scale * n ^ exponent`, fitted by least squares on the logarithms. */
interface PowerLaw {
  scale: number;
  exponent: number;
}

function fit(points: { n: number; ms: number }[]): PowerLaw {
  const xs = points.map((p) => Math.log(p.n));
  const ys = points.map((p) => Math.log(p.ms));
  const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
  const [mx, my] = [mean(xs), mean(ys)];
  const spread = xs.reduce((sum, x) => sum + (x - mx) ** 2, 0);
  // One graph tells nothing of the slope: assume time proportional to the size.
  const exponent =
    points.length < 2 || spread === 0
      ? 1
      : xs.reduce((sum, x, i) => sum + (x - mx) * (ys[i]! - my), 0) / spread;
  return { exponent, scale: Math.exp(my - exponent * mx) };
}

type Calibration = Partial<Record<AlgorithmId, PowerLaw>>;

/** The cost of a query of every algorithm in the newest complete E1 that is not a service run. */
async function calibrate(db: Database): Promise<{ id: number; law: Calibration } | undefined> {
  const e1 = (await listExperiments(db)).find(
    (e) => e.name === 'E1' && e.status === 'done' && !e.archived,
  );
  if (!e1) return undefined;
  const nodes = new Map(e1.config.plan.graphs.map((g) => [g.id, g.nodes]));
  const points = new Map<AlgorithmId, { n: number; ms: number }[]>();
  for (const row of (await experimentSummary(db, e1.id)).rows) {
    const n = nodes.get(row.graphId);
    if (n === undefined || row.timeMs.mean <= 0) continue;
    points.set(row.algorithm, [...(points.get(row.algorithm) ?? []), { n, ms: row.timeMs.mean }]);
  }
  const law: Calibration = {};
  for (const [algorithm, list] of points) law[algorithm] = fit(list);
  return { id: e1.id, law };
}

/** Per variant and graph: starting a process, reading the graph, a few seconds of the warm-up. */
const VARIANT_OVERHEAD_S = 4;
/** Per pair and variant: messages between the processes, a write to the database. */
const PAIR_OVERHEAD_MS = 0.15;
/** Reading a graph file, bytes per second. */
const READ_BYTES_PER_S = 400e6;

function estimateRun(
  config: StoredConfig,
  law: Calibration,
  metas: readonly GraphMeta[],
): { seconds: number; queries: number } {
  const cost = (algorithm: AlgorithmId, n: number) => {
    // JPS has no road counterpart in E1: A* on the same grid is the nearest thing.
    const known = law[algorithm] ?? law.astar ?? law.dijkstra;
    return known ? known.scale * n ** known.exponent : 0;
  };
  let seconds = 0;
  let queries = 0;
  for (const graph of config.plan.graphs) {
    const reference = cost('dijkstra', graph.nodes);
    const size = metas.find((m) => m.id === graph.id)?.file_size ?? 0;
    for (const variant of config.algorithms) {
      const run = cost(variant.algorithm, graph.nodes);
      seconds +=
        VARIANT_OVERHEAD_S +
        size / READ_BYTES_PER_S +
        (graph.pairs * (run * config.repeats + PAIR_OVERHEAD_MS) +
          config.warmup * run * config.repeats) /
          1000;
      queries += graph.pairs * config.repeats;
    }
    seconds += (graph.pairs * reference) / 1000;
  }
  return { seconds, queries };
}

const minutes = (seconds: number) =>
  seconds < 90 ? `${seconds.toFixed(0)} с` : `${(seconds / 60).toFixed(0)} хв`;

/** What the preprocessing step builds: landmarks of both metrics, the first build is a warm-up. */
function estimatePreprocess(
  step: Extract<Step, { preprocess: unknown }>['preprocess'],
  metas: readonly GraphMeta[],
): number {
  // The cost of a landmark per vertex, from the 16 landmarks of the Kyiv oblast: 0.71 s.
  const perVertexLandmark = 0.71 / (84_635 * 16);
  const repeats = (step.repeats ?? 5) + 1;
  let seconds = 0;
  for (const id of step.graphs) {
    const nodes = metas.find((m) => m.id === id)?.nodes ?? 0;
    for (const count of step.landmarks) seconds += 2 * repeats * nodes * count * perVertexLandmark;
  }
  return seconds;
}

export async function final(
  db: Database,
  graphsDir: string,
  args: string[],
  runConfig: RunConfig,
): Promise<void> {
  const { values } = parseArgs({
    args,
    options: {
      file: { type: 'string' },
      list: { type: 'boolean' },
      only: { type: 'string' },
      'skip-warmup': { type: 'boolean' },
    },
  });
  const path = resolve(values.file ?? 'experiments/final.yaml');
  const parsed = fileSchema.safeParse(parse(await readFile(path, 'utf8')));
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new ConfigError(`Invalid ${path}:\n${issues.join('\n')}`);
  }
  const only = values.only?.split(',').map((name) => name.trim().toLowerCase());
  const steps = parsed.data.steps.filter(
    (step) =>
      !only ||
      ('run' in step
        ? only.includes(step.run.replace(/^.*[\\/]/, '').replace(/\.ya?ml$/, ''))
        : only.includes('preprocess')),
  );
  if (steps.length === 0) throw new ConfigError(`--only ${values.only}: no such steps`);

  const { graphs: metas } = await readGraphMetas(graphsDir);
  const plan = async (file: string) =>
    planExperiment(readOptions(await readConfigFile(resolve(file)), {}), metas);

  if (values.list) {
    const calibration = await calibrate(db);
    if (!calibration) console.log('No complete E1 to estimate from: run E1 first.');
    else console.log(`Estimated from the mean times of E1 (experiment ${calibration.id}).`);
    const rows = [];
    let total = 0;
    for (const step of steps) {
      if ('run' in step) {
        const stored = await plan(step.run);
        const estimate = calibration && estimateRun(stored, calibration.law, metas);
        total += estimate?.seconds ?? 0;
        rows.push({
          step: stored.name,
          graphs: stored.plan.graphs.length,
          variants: stored.algorithms.length,
          pairs: stored.plan.graphs.reduce((sum, g) => sum + g.pairs, 0),
          queries: estimate?.queries.toLocaleString('uk-UA'),
          estimate: estimate ? minutes(estimate.seconds) : '?',
        });
      } else {
        const seconds = estimatePreprocess(step.preprocess, metas);
        total += seconds;
        rows.push({
          step: `preprocess ${step.preprocess.landmarks.join('/')}`,
          graphs: step.preprocess.graphs.length,
          estimate: minutes(seconds),
        });
      }
    }
    if (parsed.data.warmup && !values['skip-warmup']) {
      const warmup =
        calibration && estimateRun(await plan(parsed.data.warmup), calibration.law, metas);
      total += warmup?.seconds ?? 0;
    }
    console.table(rows);
    console.log(`Total, with the warm-up run: about ${minutes(total)} (rough: ±50 %).`);
    return;
  }

  if (parsed.data.warmup && !values['skip-warmup']) {
    console.log('Warm-up run (discarded)');
    const id = await runConfig(['--config', parsed.data.warmup, '--fresh']);
    if (id !== undefined) await setArchived(db, [id], true);
  }
  for (const [index, step] of steps.entries()) {
    const label = 'run' in step ? step.run : `preprocess ${step.preprocess.graphs.join(',')}`;
    console.log(`\n[${index + 1}/${steps.length}] ${label}`);
    if ('run' in step) {
      await runConfig(['--config', step.run]);
      continue;
    }
    const { graphs, landmarks, strategy, repeats } = step.preprocess;
    for (const graph of graphs) {
      for (const count of landmarks) {
        await preprocess(db, graphsDir, [
          '--graph',
          graph,
          '--landmarks',
          String(count),
          ...(strategy ? ['--strategy', strategy] : []),
          ...(repeats ? ['--repeats', String(repeats)] : []),
        ]);
      }
    }
  }
  console.log('\nAll final runs are complete.');
}
