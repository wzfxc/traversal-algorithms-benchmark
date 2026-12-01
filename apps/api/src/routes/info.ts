/** Server state and the algorithm registry. */
import { ALGORITHMS, HEURISTICS } from '@pathfinding/algorithms';
import {
  ALGORITHM_GRAPHS,
  algorithmsResponseSchema,
  uk,
  type HeuristicKind,
} from '@pathfinding/shared';
import { z } from 'zod';

import type { App, Services } from '../app';

const healthSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  database: z.enum(['ok', 'unavailable']),
  graphs: z.int(),
  workers: z.int(),
  cache: z.object({
    limitBytes: z.number(),
    usedBytes: z.number(),
    graphs: z.array(z.object({ id: z.string(), bytes: z.number() })),
  }),
  memory: z.object({ rssBytes: z.number() }),
});

export function infoRoutes(app: App, { catalog, cache, routes, database }: Services): void {
  app.get('/health', { schema: { response: { 200: healthSchema } } }, async () => {
    let reachable = true;
    try {
      await database.$queryRaw`SELECT 1`;
    } catch (error) {
      app.log.warn({ error }, 'database unavailable');
      reachable = false;
    }
    return {
      // Searches work without the database; experiments will not.
      status: reachable ? ('ok' as const) : ('degraded' as const),
      database: reachable ? ('ok' as const) : ('unavailable' as const),
      graphs: catalog.list().length,
      workers: routes.workers,
      cache: cache.status(),
      memory: { rssBytes: process.memoryUsage.rss() },
    };
  });

  app.get('/algorithms', { schema: { response: { 200: algorithmsResponseSchema } } }, () => ({
    algorithms: Object.values(ALGORITHMS).map(({ id, name, usesHeuristic, usesWeight }) => ({
      id,
      name,
      ...uk.algorithms[id],
      usesHeuristic,
      usesWeight,
      availableOn: [...ALGORITHM_GRAPHS[id]],
    })),
    heuristics: (Object.keys(HEURISTICS) as HeuristicKind[]).map((id) => ({
      id,
      on: HEURISTICS[id].on,
      admissible: HEURISTICS[id].admissible,
      needsStraightSteps: HEURISTICS[id].needsStraightSteps ?? false,
    })),
  }));
}
