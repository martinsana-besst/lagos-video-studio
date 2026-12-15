/**
 * Fábrica principal da aplicação Fastify do backend da plataforma Lagos.
 * Configura plugins HTTP (CORS, cookies e multipart), tratamento global de erros,
 * instanciação dos adapters de infraestrutura (Storage, PDF, IA, TTS, Renderer, Drive, Sheets e HeyGen)
 * e registro de todas as rotas da API.
 */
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

/**
 * Dependências opcionais injetáveis na construção da aplicação (útil para testes e mocks).
 */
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

/**
 * Instância montada da aplicação Fastify acompanhada dos serviços e adapters principais.
 */
export interface BuiltApp {
  app: FastifyInstance;
  renderQueue: RenderQueueService;
  storage: StorageProvider;
  drive: DriveProvider;
  sheets: GoogleSheetsProvider;
}

/**
 * Constrói e configura a instância Fastify da API Lagos com todas as rotas e providers.
 */
export async function buildApp(
  db: DatabaseClient,
  config: AppConfig,
  overrides: AppDependencies = {},
): Promise<BuiltApp> {
  const app = Fastify({ logger: false });

  // Registra CORS permitindo o frontend configurado e origens locais de desenvolvimento
  await app.register(cors, {
    origin: Array.from(new Set([config.webOrigin, 'http://localhost:3000', 'http://127.0.0.1:3000'])),
    credentials: true,
  });
  await app.register(cookie);
  // Habilita upload multipart com limite de 50 MB por arquivo
  await app.register(multipart, {
    limits: {
      fileSize: 50 * 1024 * 1024,
    },
  });

  // Padroniza respostas de erro de domínio e falhas inesperadas do servidor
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

  // Resolve o adapter de armazenamento (S3 remoto ou fallback compatível em disco local)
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

  // Instancia os providers de PDF, IA generativa, síntese de voz (TTS) e renderização de vídeo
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
  // Em ambiente Netlify ou modo simulador, evita renderização pesada via Chromium/FFmpeg
  const useSimulatorRenderer =
    process.env.NETLIFY === 'true' || process.env.RENDER_MODE === 'simulator';
  const renderer: VideoRendererProvider =
    overrides.renderer ??
    (useSimulatorRenderer
      ? new SimulatorVideoRendererProvider()
      : new RemotionFfmpegRendererProvider(config.chromeExecutablePath));
  // Inicializa integrações externas (Google Drive, Google Sheets e HeyGen) e fila de renderização
  const drive: DriveProvider =
    overrides.drive ??
    new GoogleDriveRestAdapter(config.googleServiceAccountJson, config.localDriveOutboxDir);
  const sheets: GoogleSheetsProvider =
    overrides.sheets ?? new GoogleSheetsRestAdapter(config.googleServiceAccountJson);
  const heygen: HeyGenProvider =
    overrides.heygen ?? createHeyGenProvider(config.heygenApiKey);

  const renderQueue = new RenderQueueService(db, storage, tts, renderer, heygen);

  // Endpoint público de verificação de saúde do serviço
  app.get('/api/health', async () => ({ ok: true, service: '@lagos/api' }));

  // Registra os grupos de rotas de autenticação, sistema, projetos, produção e exportação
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
