/**
 * Ponto de entrada (entrypoint) do servidor HTTP da API da plataforma Lagos.
 * Inicializa a configuração, conecta ao banco de dados, executa o seed inicial,
 * inicia o worker de agendamentos e registra o encerramento gracioso do processo.
 */
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createDatabase } from './db/client.js';
import { runSeed, seedDemoSeriesIfEmpty } from './db/seed.js';
import { startScheduleWorker } from './services/scheduler-batch.service.js';

// Carrega configurações do ambiente e inicializa o banco PostgreSQL ou PGlite
const config = loadConfig();
const dbHandle = await createDatabase({
  databaseUrl: config.databaseUrl || undefined,
  pgliteDataDir: config.pgliteDataDir,
});

// Garante dados base da plataforma e opcionalmente cria a série de demonstração
const seeded = await runSeed(dbHandle.db, config.defaultDriveExportFolderId);
if (process.env.AUTO_SEED_DEMO === 'true') {
  await seedDemoSeriesIfEmpty(dbHandle.db, seeded);
}
// Monta a aplicação Fastify e inicia o agendador periódico de lotes (a cada 60s)
const { app } = await buildApp(dbHandle.db, config);
const stopScheduler = startScheduleWorker(dbHandle.db, 60_000);

await app.listen({ port: config.port, host: '0.0.0.0' });
console.log(`Lagos Video Studio API rodando em http://localhost:${config.port}`);

// Encerra worker, servidor Fastify e pool/instância de banco ao receber sinais do SO
const shutdown = async () => {
  stopScheduler();
  await app.close();
  await dbHandle.close();
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
