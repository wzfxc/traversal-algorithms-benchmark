# The API (and the benchmark CLI) and the web application, from one workspace install.
#
#   docker build --target api .   docker build --target web .
#
# Packages are run from their TypeScript sources (tsx), as in development.

FROM node:26-slim AS workspace
RUN npm install --global pnpm@12.21.0
WORKDIR /app
COPY . .
# The postinstall script generates the Prisma client.
RUN pnpm install --frozen-lockfile

FROM workspace AS api
ENV NODE_ENV=production \
    API_HOST=0.0.0.0 \
    GRAPHS_DIR=/data/graphs
EXPOSE 4000
# Migrations and the table of graphs first; the files themselves are mounted at /data/graphs.
CMD ["sh", "-c", "pnpm db:migrate && pnpm db:sync-graphs && pnpm --filter @pathfinding/api start"]

FROM workspace AS web-build
# Inlined into the browser bundle, so they are needed here and not at run time.
ARG NEXT_PUBLIC_API_URL=http://localhost:4000/api
ARG NEXT_PUBLIC_MAP_STYLE_URL=https://tiles.openfreemap.org/styles/liberty
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_MAP_STYLE_URL=$NEXT_PUBLIC_MAP_STYLE_URL \
    NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter @pathfinding/web build

FROM node:26-slim AS web
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=web-build /app/apps/web/.next/standalone ./
COPY --from=web-build /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=web-build /app/apps/web/public* ./apps/web/public
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
