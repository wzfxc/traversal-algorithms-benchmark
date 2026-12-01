import { defineConfig } from 'prisma/config';

import { loadRootEnv } from './src/env';

loadRootEnv();

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // Not needed to generate the client, so a missing value is not an error here.
  datasource: { url: process.env.DATABASE_URL ?? '' },
});
