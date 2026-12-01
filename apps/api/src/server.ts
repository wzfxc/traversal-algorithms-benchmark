import { loadRootEnv } from '@pathfinding/db';

import { buildApp } from './app';
import { readConfig } from './config';

loadRootEnv();
const config = readConfig();
const app = await buildApp(config);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void app.close().then(() => process.exit(0));
  });
}

await app.listen({ host: config.host, port: config.port });
