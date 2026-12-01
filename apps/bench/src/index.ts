/**
 * The benchmark CLI (docs/SPEC.md, 11):
 *
 *     pnpm bench run --config experiments/e1.yaml
 *     pnpm bench run --graphs kyiv,lviv --algorithms dijkstra,astar --pairs 1000 --seed 42
 *     pnpm bench list
 *     pnpm bench export <experimentId> --out results.csv
 *     pnpm bench preprocess --graph kyiv --algorithm alt --landmarks 16
 */
import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { parseArgs } from 'node:util';

import {
  createDatabase,
  createExperiment,
  executeExperiment,
  experimentCsv,
  findExperiment,
  listExperiments,
  loadRootEnv,
  readExperiment,
  REPO_ROOT,
  resolvePairsFrom,
  type Database,
} from '@pathfinding/db';
import { ConfigError, planExperiment, type Progress } from '@pathfinding/experiments';
import { readGraphMetas } from '@pathfinding/graph/node';
import { resolve } from 'node:path';

import { readConfigFile, readOptions, OPTIONS } from './config';
import { measureInWorkers } from './parallel';
import { preprocess } from './preprocess';

const USAGE = `Usage:
  pnpm bench run --config <file.yaml> [options]
  pnpm bench run --graphs a,b --algorithms dijkstra,astar [options]
      --pairs N --repeats N --seed N --warmup N --metric length|time --heuristic NAME
      --sampling random|rank --name TEXT --include-partial --require-ac
      --isolation process|thread   where each algorithm is measured
      --no-pin      do not restrict measuring processes to the performance cores
      --pairs-from NAME   the pairs of the newest complete experiment of that name
      --workers N   graphs measured at the same time (1 for final timings)
      --fresh       start a new experiment instead of continuing an equal one
  pnpm bench list
  pnpm bench export <experimentId> [--out results.csv]
  pnpm bench preprocess --graph <id> [--algorithm alt] [--landmarks 16]
      [--metric length|time] [--strategy farthest|avoid] [--seed N]`;

/** At most one line a second, and the last pair of every graph. */
function progressPrinter(): (progress: Progress) => void {
  let printed = 0;
  return ({ graphId, done, total }) => {
    if (done < total && Date.now() - printed < 1000) return;
    printed = Date.now();
    console.log(`  ${graphId}: ${done}/${total}`);
  };
}

async function run(db: Database, graphsDir: string, args: string[]): Promise<void> {
  const { values } = parseArgs({ args, options: OPTIONS, strict: true });
  const workers = Number(values.workers ?? 1);
  if (!(Number.isInteger(workers) && workers >= 1)) throw new ConfigError('--workers: a number');

  const fromFile = values.config ? await readConfigFile(values.config) : {};
  const config = readOptions(fromFile, values);
  const { graphs } = await readGraphMetas(graphsDir);
  const planned = await resolvePairsFrom(db, planExperiment(config, graphs));
  if (planned.plan.skippedPartial.length) {
    console.log(`Skipped partial graphs: ${planned.plan.skippedPartial.join(', ')}`);
  }

  const existing = values.fresh ? undefined : await findExperiment(db, 'cli', planned);
  if (existing?.status === 'done') {
    console.log(`Experiment ${existing.id} is already complete (--fresh measures it again).`);
    return;
  }
  const id = existing?.id ?? (await createExperiment(db, 'cli', planned));
  console.log(`${existing ? 'Continuing' : 'Starting'} experiment ${id} "${planned.name}"`);

  const onProgress = progressPrinter();
  const started = Date.now();
  await executeExperiment(db, id, {
    graphsDir,
    workers,
    onProgress,
    warn: (message) => console.warn(`WARNING: ${message}`),
    measure:
      workers > 1
        ? (stored) => measureInWorkers(stored, { id, workers, graphsDir, onProgress })
        : undefined,
  });
  console.log(`Experiment ${id} done in ${((Date.now() - started) / 60_000).toFixed(1)} min.`);
}

async function list(db: Database): Promise<void> {
  const experiments = await listExperiments(db);
  if (experiments.length === 0) return console.log('No experiments.');
  console.table(
    experiments.map((e) => ({
      id: e.id,
      name: e.name,
      source: e.source,
      status: e.status,
      pairs: `${e.progress.done}/${e.progress.total}`,
      graphs: e.config.plan.graphs.map((g) => g.id).join(', '),
      created: e.createdAt.slice(0, 16).replace('T', ' '),
    })),
  );
}

async function exportCsv(db: Database, args: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args,
    options: { out: { type: 'string' } },
    allowPositionals: true,
  });
  const id = Number(positionals[0]);
  const experiment = Number.isInteger(id) ? await readExperiment(db, id) : undefined;
  if (!experiment) throw new ConfigError(`No experiment "${positionals[0] ?? ''}"`);
  const path = resolve(values.out ?? `experiment-${id}.csv`);
  await pipeline(Readable.from(experimentCsv(db, id, experiment.config)), createWriteStream(path));
  console.log(`Wrote ${path}`);
}

loadRootEnv();
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set: copy .env.example to .env');
const graphsDir = resolve(REPO_ROOT, process.env.GRAPHS_DIR ?? './data/graphs');

// pnpm passes a separating `--` through.
const [command, ...args] = process.argv.slice(2).filter((argument) => argument !== '--');
const db = createDatabase(url);
try {
  if (command === 'run') await run(db, graphsDir, args);
  else if (command === 'list') await list(db);
  else if (command === 'export') await exportCsv(db, args);
  else if (command === 'preprocess') await preprocess(db, graphsDir, args);
  else {
    console.log(USAGE);
    process.exitCode = command === undefined || command === 'help' ? 0 : 1;
  }
} catch (error) {
  // A mistake in the request needs no stack trace.
  console.error(error instanceof ConfigError ? error.message : error);
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
