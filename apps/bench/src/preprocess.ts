/** `pnpm bench preprocess`: compute landmarks ahead of time and record what they cost. */
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { landmarksFor, syncGraphs, type Database } from '@pathfinding/db';
import { ConfigError, powerState } from '@pathfinding/experiments';
import { loadGraph, readGraphMetas } from '@pathfinding/graph/node';
import { DEFAULT_LANDMARKS, LANDMARK_STRATEGIES, metricSchema } from '@pathfinding/shared';
import { z } from 'zod';

const options = z.object({
  graph: z.string({ error: 'required' }),
  algorithm: z.literal('alt').default('alt'),
  landmarks: z.coerce.number().int().min(1).max(64).default(DEFAULT_LANDMARKS),
  metric: metricSchema.optional(),
  strategy: z.enum(LANDMARK_STRATEGIES).optional(),
  seed: z.coerce.number().int().nonnegative().optional(),
  repeats: z.coerce.number().int().min(1).max(20).default(5),
});

export async function preprocess(db: Database, graphsDir: string, args: string[]): Promise<void> {
  const text = { type: 'string' } as const;
  const { values } = parseArgs({
    args,
    options: {
      graph: text,
      algorithm: text,
      landmarks: text,
      metric: text,
      strategy: text,
      seed: text,
      repeats: text,
      'allow-slow': { type: 'boolean' },
    },
  });
  const parsed = options.safeParse(values);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  --${i.path.join('.')}: ${i.message}`);
    throw new ConfigError(`Invalid options:\n${issues.join('\n')}`);
  }
  const { graph: graphId, landmarks: count, strategy, seed, repeats } = parsed.data;

  // Timings are only comparable in the mode of the final measurements (SPEC 11.2).
  const power = await powerState();
  if (
    process.platform === 'win32' &&
    !values['allow-slow'] &&
    (power.source !== 'ac' || power.mode !== 'best-performance')
  ) {
    throw new ConfigError(
      `Preprocessing is timed only on mains power in the "best performance" mode (now: ${power.source}, ${power.mode ?? 'unknown'}). --allow-slow measures anyway.`,
    );
  }

  const { graphs } = await readGraphMetas(graphsDir);
  const meta = graphs.find((g) => g.id === graphId);
  if (!meta) throw new ConfigError(`Unknown graph "${graphId}"`);
  await syncGraphs(db, [meta]);
  const graph = await loadGraph(join(graphsDir, `${graphId}.bin`));

  // Without --metric both are prepared.
  for (const metric of parsed.data.metric ? [parsed.data.metric] : metricSchema.options) {
    // The first build warms the JIT up and is recorded as such; the median of the rest is reported.
    const times: number[] = [];
    let last: Awaited<ReturnType<typeof landmarksFor>> | undefined;
    for (let attempt = 0; attempt <= repeats; attempt++) {
      last = await landmarksFor(
        db,
        graph,
        { graphsDir, graphId, graphSha256: meta.file_sha256, metric, count, strategy, seed },
        { rebuild: true, power, warmup: attempt === 0 },
      );
      if (attempt > 0) times.push(last.preprocessingMs);
    }
    times.sort((a, b) => a - b);
    const median = times[Math.floor(times.length / 2)] ?? 0;
    console.log(
      `${graphId}, ${metric}: ${last?.landmarks.ids.length} landmarks (${last?.strategy}) in ` +
        `${(median / 1000).toFixed(2)} s (median of ${repeats}, ${(times[0]! / 1000).toFixed(2)}-` +
        `${(times.at(-1)! / 1000).toFixed(2)}), ${((last?.buffer.byteLength ?? 0) / 2 ** 20).toFixed(1)} MiB`,
    );
  }
}
