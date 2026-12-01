/** Experiments: the small online ones and the results of all of them, the CLI's included. */
import { Readable } from 'node:stream';

import {
  experimentCsv,
  experimentRuns,
  experimentSummary,
  listExperiments,
  queueExperiment,
  readExperiment,
} from '@pathfinding/db';
import { ConfigError, planExperiment } from '@pathfinding/experiments';
import {
  experimentConfigSchema,
  experimentSchema,
  experimentsResponseSchema,
  ONLINE_LIMITS,
  onlineExperimentSchema,
  runsQuerySchema,
  runsResponseSchema,
  summarySchema,
  type Experiment,
  type ExperimentSummary,
} from '@pathfinding/shared';
import { z } from 'zod';

import type { App, Services } from '../app';
import { HttpError } from '../errors';

const params = z.object({ id: z.coerce.number().int().positive().max(2_147_483_647) });

export function experimentRoutes(app: App, { catalog, database, experiments }: Services): void {
  /** The results of a finished experiment never change. */
  const summaries = new Map<string, ExperimentSummary>();

  // Searches work without the database; these routes do not.
  app.addHook('preHandler', async (request) => {
    try {
      await database.$queryRaw`SELECT 1`;
    } catch (error) {
      request.log.warn({ error }, 'database unavailable');
      throw new HttpError(503, 'database_unavailable', 'The database is unavailable');
    }
  });

  const found = async (id: number): Promise<Experiment> => {
    const experiment = await readExperiment(database, id);
    if (!experiment) throw new HttpError(404, 'experiment_not_found', `No experiment ${id}`);
    return experiment;
  };

  app.post(
    '/experiments',
    { schema: { body: onlineExperimentSchema, response: { 201: experimentSchema } } },
    async (request, reply) => {
      let config;
      try {
        config = planExperiment(experimentConfigSchema.parse(request.body), catalog.list());
      } catch (error) {
        if (error instanceof ConfigError) {
          throw new HttpError(400, 'invalid_request', error.message);
        }
        throw error;
      }
      // There is no authentication: at least the queue must not grow without bound.
      const id = await queueExperiment(database, config, ONLINE_LIMITS.queued);
      if (id === undefined) {
        throw new HttpError(429, 'queue_full', 'Too many experiments are waiting');
      }
      const created = await found(id);
      experiments.poke();
      return reply.code(201).send(created);
    },
  );

  app.get(
    '/experiments',
    { schema: { response: { 200: experimentsResponseSchema } } },
    async () => ({ experiments: await listExperiments(database) }),
  );

  app.get(
    '/experiments/:id',
    { schema: { params, response: { 200: experimentSchema } } },
    (request) => found(request.params.id),
  );

  app.get(
    '/experiments/:id/summary',
    {
      schema: {
        params,
        // `centres`: only the pairs of the oblast centres, for experiments that have them.
        querystring: z.object({ subset: z.enum(['centres']).optional() }),
        response: { 200: summarySchema },
      },
    },
    async (request) => {
      const { id, status, config } = await found(request.params.id);
      const { subset } = request.query;
      const key = `${id}:${subset ?? 'all'}`;
      const cached = status === 'done' ? summaries.get(key) : undefined;
      if (cached) return cached;
      const centres = config.plan.graphs.flatMap((g) =>
        g.centres ? [{ graphId: g.id, vertices: g.centres }] : [],
      );
      if (subset === 'centres' && centres.length === 0) {
        throw new HttpError(404, 'not_found', 'This experiment has no oblast centres');
      }
      const summary = await experimentSummary(
        database,
        id,
        subset === 'centres' ? centres : undefined,
      );
      if (status === 'done') summaries.set(key, summary);
      return summary;
    },
  );

  app.get(
    '/experiments/:id/runs',
    { schema: { params, querystring: runsQuerySchema, response: { 200: runsResponseSchema } } },
    async (request) => {
      const { id } = await found(request.params.id);
      return experimentRuns(database, id, request.query);
    },
  );

  app.get('/experiments/:id/export.csv', { schema: { params } }, async (request, reply) => {
    const { id, config } = await found(request.params.id);
    return reply
      .type('text/csv; charset=utf-8')
      .header('content-disposition', `attachment; filename="experiment-${id}.csv"`)
      .send(Readable.from(experimentCsv(database, id, config)));
  });
}
