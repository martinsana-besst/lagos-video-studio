import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createDatabase } from './db/client.js';
import { runSeed, seedDemoSeriesIfEmpty } from './db/seed.js';
import { startScheduleWorker } from './services/scheduler-batch.service.js';

const config = loadConfig();
const dbHandle = await createDatabase({
  databaseUrl: config.databaseUrl || undefined,
  pgliteDataDir: config.pgliteDataDir,
});

const seeded = await runSeed(dbHandle.db, config.defaultDriveExportFolderId);
if (process.env.AUTO_SEED_DEMO === 'true') {
  await seedDemoSeriesIfEmpty(dbHandle.db, seeded);
}
const { app } = await buildApp(dbHandle.db, config);
const stopScheduler = startScheduleWorker(dbHandle.db, 60_000);

await app.listen({ port: config.port, host: '0.0.0.0' });
console.log(`Lagos Video Studio API rodando em http://localhost:${config.port}`);

const shutdown = async () => {
  stopScheduler();
  await app.close();
  await dbHandle.close();
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
