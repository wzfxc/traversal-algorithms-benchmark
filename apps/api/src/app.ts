/** The Fastify application, built apart from `server.ts` so that tests can drive it. */
import compress from '@fastify/compress';
import cors from '@fastify/cors';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify, { type FastifyError, type FastifyServerOptions } from 'fastify';
import {
  hasZodFastifySchemaValidationErrors,
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';

import { createDatabase, type Database } from '@pathfinding/db';

import { Catalog } from './catalog';
import type { Config } from './config';
import { HttpError } from './errors';
import { ExperimentRunner } from './experiment-runner';
import { GraphCache } from './graph-cache';
import { RouteService } from './route-service';
import { experimentRoutes } from './routes/experiments';
import { graphRoutes } from './routes/graphs';
import { infoRoutes } from './routes/info';
import { searchRoutes } from './routes/search';

export interface Services {
  config: Config;
  catalog: Catalog;
  cache: GraphCache;
  routes: RouteService;
  database: Database;
  experiments: ExperimentRunner;
}

function createServer(logger: FastifyServerOptions['logger']) {
  return Fastify({ logger }).withTypeProvider<ZodTypeProvider>();
}

export type App = ReturnType<typeof createServer>;

export async function buildApp(
  config: Config,
  { logger = true }: { logger?: FastifyServerOptions['logger'] } = {},
): Promise<App> {
  const app = createServer(logger);
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.setErrorHandler((error: FastifyError, request, reply) => {
    const send = (status: number, code: string, message: string) =>
      reply.code(status).type('application/json').serializer(JSON.stringify).send({
        error: { code, message },
      });
    if (hasZodFastifySchemaValidationErrors(error)) {
      const issues = error.validation.map(
        (issue) => `${error.validationContext}${issue.instancePath}: ${issue.message}`,
      );
      return send(400, 'validation_error', issues.join('; '));
    }
    if (error instanceof HttpError) return send(error.statusCode, error.code, error.message);
    // Errors of Fastify itself (malformed JSON, body too large) carry a 4xx status.
    if (error.statusCode && error.statusCode < 500) {
      return send(error.statusCode, 'invalid_request', error.message);
    }
    request.log.error(error);
    return send(500, 'internal_error', 'Internal server error');
  });
  app.setNotFoundHandler((request, reply) =>
    reply
      .code(404)
      .send({ error: { code: 'not_found', message: `No route ${request.method} ${request.url}` } }),
  );

  await app.register(cors, { origin: config.webOrigin });
  // Traces and network files compress well; by default binary data would be sent as is.
  await app.register(compress, {
    customTypes: /^(application\/(json|octet-stream)|text\/)/,
    threshold: 1024,
  });
  await app.register(swagger, {
    openapi: { info: { title: 'Pathfinding API', version: '0.1.0' } },
    transform: jsonSchemaTransform,
  });
  await app.register(swaggerUi, { routePrefix: '/api/docs' });

  const catalog = await Catalog.read(config.graphsDir);
  for (const problem of catalog.problems) app.log.warn(`graph skipped: ${problem}`);
  const database = createDatabase(config.databaseUrl);
  const routes = new RouteService(config.routeWorkers, config.routeTimeoutMs);
  const services: Services = {
    config,
    catalog,
    cache: new GraphCache(catalog, config.graphCacheBytes, {
      warn: (details, message) => app.log.warn(details, message),
      preprocess: (task) => routes.preprocess(task),
    }),
    routes,
    database,
    experiments: new ExperimentRunner(
      database,
      { databaseUrl: config.databaseUrl, graphsDir: config.graphsDir },
      (error, message) => app.log.error({ error }, message),
    ),
  };
  // Not awaited: the server starts without the database too.
  app.addHook('onReady', async () => void services.experiments.start());
  app.addHook('onClose', async () => {
    await services.experiments.close();
    await services.routes.close();
    await services.database.$disconnect();
  });

  await app.register(
    async (scope) => {
      const api = scope.withTypeProvider<ZodTypeProvider>() as unknown as App;
      infoRoutes(api, services);
      graphRoutes(api, services);
      searchRoutes(api, services);
    },
    { prefix: '/api' },
  );
  // A scope of its own: these routes have a hook that requires the database.
  await app.register(
    async (scope) => {
      experimentRoutes(scope.withTypeProvider<ZodTypeProvider>() as unknown as App, services);
    },
    { prefix: '/api' },
  );
  return app;
}
