/** `pnpm bench preprocess`: compute landmarks ahead of time and record what they cost. */
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { landmarksFor, syncGraphs, type Database } from '@pathfinding/db';
import { ConfigError } from '@pathfinding/experiments';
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
    },
  });
  const parsed = options.safeParse(values);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  --${i.path.join('.')}: ${i.message}`);
    throw new ConfigError(`Invalid options:\n${issues.join('\n')}`);
  }
  const { graph: graphId, landmarks: count, strategy, seed } = parsed.data;

  const { graphs } = await readGraphMetas(graphsDir);
  const meta = graphs.find((g) => g.id === graphId);
  if (!meta) throw new ConfigError(`Unknown graph "${graphId}"`);
  await syncGraphs(db, [meta]);
  const graph = await loadGraph(join(graphsDir, `${graphId}.bin`));

  // Without --metric both are prepared.
  for (const metric of parsed.data.metric ? [parsed.data.metric] : metricSchema.options) {
    const built = await landmarksFor(
      db,
      graph,
      { graphsDir, graphId, graphSha256: meta.file_sha256, metric, count, strategy, seed },
      { rebuild: true },
    );
    console.log(
      `${graphId}, ${metric}: ${built.landmarks.ids.length} landmarks (${built.strategy}) in ` +
        `${(built.preprocessingMs / 1000).toFixed(1)} s, ` +
        `${(built.buffer.byteLength / 2 ** 20).toFixed(1)} MiB`,
    );
  }
}
