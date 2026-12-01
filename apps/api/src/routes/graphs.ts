/** The graphs: list, towns, drawing data and snapping a click to a vertex. */
import { haversine } from '@pathfinding/graph';
import {
  anchorSchema,
  encodeNetwork,
  graphSummarySchema,
  nearestQuerySchema,
  nearestResponseSchema,
  NETWORK_LINE_KINDS,
} from '@pathfinding/shared';
import { z } from 'zod';

import type { App, Services } from '../app';
import { summaryOf } from '../catalog';
import { HttpError } from '../errors';
import { networkOf } from '../geometry';

const params = z.object({ id: z.string() });

export function graphRoutes(app: App, { catalog, cache }: Services): void {
  app.get(
    '/graphs',
    { schema: { response: { 200: z.object({ graphs: z.array(graphSummarySchema) }) } } },
    () => ({ graphs: catalog.list().map(summaryOf) }),
  );

  app.get(
    '/graphs/:id/anchors',
    { schema: { params, response: { 200: z.object({ anchors: z.array(anchorSchema) }) } } },
    async (request) => {
      const { graph, meta } = await cache.get(request.params.id);
      return {
        anchors: meta.anchors.map(({ name_uk, population, vertex }) => ({
          name: name_uk,
          population,
          vertex,
          lat: graph.lat[vertex]!,
          lon: graph.lon[vertex]!,
        })),
      };
    },
  );

  app.get(
    '/graphs/:id/nearest',
    {
      schema: { params, querystring: nearestQuerySchema, response: { 200: nearestResponseSchema } },
    },
    async (request) => {
      const { graph, nearest } = await cache.get(request.params.id);
      const { lat, lon } = request.query;
      const vertex = nearest().nearest(lat, lon);
      return {
        vertex,
        lat: graph.lat[vertex]!,
        lon: graph.lon[vertex]!,
        distanceMeters: haversine(lat, lon, graph.lat[vertex]!, graph.lon[vertex]!),
      };
    },
  );

  app.get(
    '/graphs/:id/network',
    {
      schema: {
        description:
          'Binary (PFN1, see packages/shared/src/binary.ts): vertex coordinates and, with ' +
          '`lines=true`, road polylines. Not for `union` and `full` graphs.',
        params,
        querystring: z.object({ lines: z.enum(['true', 'false']).default('false') }),
      },
    },
    async (request, reply) => {
      const meta = catalog.get(request.params.id);
      const lines = request.query.lines === 'true';
      if (lines && !NETWORK_LINE_KINDS.includes(meta.kind)) {
        throw new HttpError(
          400,
          'network_too_large',
          `Roads of a "${meta.kind}" graph are not drawn`,
        );
      }
      const etag = `"${meta.file_sha256.slice(0, 32)}-${lines ? 'lines' : 'vertices'}"`;
      reply.header('etag', etag).header('cache-control', 'no-cache');
      if (request.headers['if-none-match'] === etag) return reply.code(304).send();
      const { graph } = await cache.get(meta.id);
      return reply
        .type('application/octet-stream')
        .send(Buffer.from(encodeNetwork(networkOf(graph, lines))));
    },
  );
}
