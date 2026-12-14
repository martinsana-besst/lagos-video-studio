import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import Fastify, { type FastifyInstance } from 'fastify';
import { DomainRuleError } from '@lagos/shared';
import type { AppConfig } from './config.js';
import type { DatabaseClient } from './db/client.js';
import { OpenAiOrGeminiLlmAdapter, type AiProvider } from './providers/ai.provider.js';
import { GoogleDriveRestAdapter, type DriveProvider } from './providers/drive.provider.js';
import {
  GoogleSheetsRestAdapter,
  type GoogleSheetsProvider,
} from './providers/google-sheets.provider.js';
import { createHeyGenProvider, type HeyGenProvider } from './providers/heygen.provider.js';
import { UnpdfProvider, type PdfProvider } from './providers/pdf.provider.js';
import {
  RemotionFfmpegRendererProvider,
  SimulatorVideoRendererProvider,
  type VideoRendererProvider,
} from './providers/renderer.provider.js';
import {
  LocalS3CompatibleAdapter,
  S3StorageAdapter,
  type StorageProvider,
} from './providers/storage.provider.js';
import { ElevenLabsTtsAdapter, type TtsProvider } from './providers/tts.provider.js';
import { registerAuthRoutes } from './routes/auth.routes.js';
import { registerConnectorScheduleRoutes } from './routes/connectors-schedules.routes.js';
import { type ConnectorHttpFetcher } from './services/data-connector.service.js';
import { registerCostRoutes } from './routes/costs.routes.js';
import { registerExportRoutes } from './routes/exports.routes.js';
import { registerLibraryRoutes } from './routes/libraries.routes.js';
import { registerProductionRoutes } from './routes/productions.routes.js';
import { registerProjectRoutes } from './routes/projects.routes.js';
import { registerScriptRoutes } from './routes/scripts.routes.js';
import { registerSeriesRoutes } from './routes/series.routes.js';
import { registerSpreadsheetRoutes } from './routes/spreadsheets.routes.js';
import { registerStorageRoutes } from './routes/storage.routes.js';
import { registerStudioRoutes } from './routes/studio.routes.js';
import { registerSystemRoutes } from './routes/system.routes.js';
import { RenderQueueService } from './services/render-queue.service.js';

export interface AppDependencies {
  storage?: StorageProvider;
  pdf?: PdfProvider;
  ai?: AiProvider;
  tts?: TtsProvider;
  renderer?: VideoRendererProvider;
  drive?: DriveProvider;
  sheets?: GoogleSheetsProvider;
  heygen?: HeyGenProvider;
  connectorFetcher?: ConnectorHttpFetcher;
}

export interface BuiltApp {
  app: FastifyInstance;
  renderQueue: RenderQueueService;
  storage: StorageProvider;
  drive: DriveProvider;
  sheets: GoogleSheetsProvider;
}

export async function buildApp(
  db: DatabaseClient,
  config: AppConfig,
  overrides: AppDependencies = {},
): Promise<BuiltApp> {
  const app = Fastify({ logger: false });

  await app.register(cors, {
    origin: Array.from(new Set([config.webOrigin, 'http://localhost:3000', 'http://127.0.0.1:3000'])),
    credentials: true,
  });
  await app.register(cookie);
  await app.register(multipart, {
    limits: {
      fileSize: 50 * 1024 * 1024,
    },
  });

  app.setErrorHandler((err, _request, reply) => {
    if (err instanceof DomainRuleError) {
      return reply.status(err.statusCode).send({ code: err.code, message: err.message });
    }
    const status = (err as { statusCode?: number }).statusCode || 500;
    return reply.status(status).send({
      code: 'INTERNAL_ERROR',
      message: err instanceof Error ? err.message : 'Erro interno do servidor',
    });
  });

  const storage: StorageProvider =
    overrides.storage ??
    (config.s3Endpoint && config.s3AccessKeyId && config.s3SecretAccessKey
      ? new S3StorageAdapter(
          config.s3Bucket,
          config.s3Endpoint,
          config.s3Region,
          config.s3AccessKeyId,
          config.s3SecretAccessKey,
        )
      : new LocalS3CompatibleAdapter(config.localS3Dir, config.storageSigningSecret));

  const pdf: PdfProvider = overrides.pdf ?? new UnpdfProvider();
  const ai: AiProvider =
    overrides.ai ??
    new OpenAiOrGeminiLlmAdapter({
      openAiApiKey: config.openAiApiKey,
      openAiModel: config.openAiModel,
      geminiApiKey: config.geminiApiKey,
      geminiModel: config.geminiModel,
      anthropicApiKey: config.anthropicApiKey,
      anthropicModel: config.anthropicModel,
    });
  const tts: TtsProvider =
    overrides.tts ?? new ElevenLabsTtsAdapter(config.elevenLabsApiKey);
  const useSimulatorRenderer =
    process.env.NETLIFY === 'true' || process.env.RENDER_MODE === 'simulator';
  const renderer: VideoRendererProvider =
    overrides.renderer ??
    (useSimulatorRenderer
      ? new SimulatorVideoRendererProvider()
      : new RemotionFfmpegRendererProvider(config.chromeExecutablePath));
  const drive: DriveProvider =
    overrides.drive ??
    new GoogleDriveRestAdapter(config.googleServiceAccountJson, config.localDriveOutboxDir);
  const sheets: GoogleSheetsProvider =
    overrides.sheets ?? new GoogleSheetsRestAdapter(config.googleServiceAccountJson);
  const heygen: HeyGenProvider =
    overrides.heygen ?? createHeyGenProvider(config.heygenApiKey);

  const renderQueue = new RenderQueueService(db, storage, tts, renderer, heygen);

  app.get('/api/health', async () => ({ ok: true, service: '@lagos/api' }));

  registerAuthRoutes(app, db, config.jwtSecret);
  registerSystemRoutes(app, db, config.jwtSecret);
  registerLibraryRoutes(app, db, config.jwtSecret);
  registerCostRoutes(app, db, config.jwtSecret);
  registerConnectorScheduleRoutes(app, db, config.jwtSecret, {
    connectorFetcher: overrides.connectorFetcher,
  });
  registerProjectRoutes(app, db, config.jwtSecret);
  registerProductionRoutes(app, db, config.jwtSecret, { storage, pdf, ai });
  registerSpreadsheetRoutes(app, db, config.jwtSecret, { storage, ai, sheets });
  registerScriptRoutes(app, db, config.jwtSecret, ai);
  registerSeriesRoutes(app, db, config.jwtSecret, { ai, renderQueue });
  registerStudioRoutes(app, db, config.jwtSecret, { storage, tts, renderQueue });
  registerExportRoutes(app, db, config.jwtSecret, { storage, drive });
  registerStorageRoutes(app, db, config.jwtSecret, storage);

  return { app, renderQueue, storage, drive, sheets };
}
