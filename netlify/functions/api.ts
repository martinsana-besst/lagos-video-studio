/**
 * Adaptador Serverless (Netlify Functions) para a API da plataforma Lagos.
 * Inicializa em memória (com cache entre invocações) a instância Fastify conectada ao
 * banco PGlite/Postgres com seed automático, traduzindo Web Requests/Responses via `app.inject`.
 */
import { buildApp, type BuiltApp } from '../../apps/api/src/app.js';
import { loadConfig } from '../../apps/api/src/config.js';
import { createDatabase } from '../../apps/api/src/db/client.js';
import { runSeed, seedDemoSeriesIfEmpty } from '../../apps/api/src/db/seed.js';

// Cache de módulo para reutilizar a instância da aplicação Fastify entre invocações quentes
let cachedAppPromise: Promise<BuiltApp> | null = null;

/**
 * Inicializa (ou retorna do cache) a aplicação Fastify configurada para execução
 * em ambiente Netlify Functions, aplicando seed inicial e dados de demonstração.
 */
async function getApp(): Promise<BuiltApp> {
  if (!cachedAppPromise) {
    cachedAppPromise = (async () => {
      process.env.NETLIFY = 'true';
      if (!process.env.RENDER_MODE) {
        process.env.RENDER_MODE = 'simulator';
      }

      const cfg = loadConfig({
        localS3Dir: '/tmp/lagos-s3-bucket',
        localDriveOutboxDir: '/tmp/lagos-drive-outbox',
        pgliteDataDir: 'memory://',
      });

      const dbHandle = await createDatabase({
        databaseUrl: cfg.databaseUrl || undefined,
        pgliteDataDir: 'memory://',
      });

      const seeded = await runSeed(dbHandle.db, cfg.defaultDriveExportFolderId);
      await seedDemoSeriesIfEmpty(dbHandle.db, seeded);

      return buildApp(dbHandle.db, cfg);
    })();
  }
  return cachedAppPromise;
}

/**
 * Handler padrão da Netlify Function que encaminha requisições HTTP Web Standard
 * para o servidor Fastify via injeção interna e converte a resposta de volta para `Response`.
 */
export default async function handler(req: Request): Promise<Response> {
  const { app } = await getApp();
  const url = new URL(req.url);
  const targetUrl = `${url.pathname}${url.search}`;

  // Copia cabeçalhos da requisição removendo host e content-length para evitar conflitos no inject
  const headers: Record<string, string> = {};
  req.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (lower !== 'host' && lower !== 'content-length') {
      headers[key] = value;
    }
  });

  // Lê o corpo binário apenas para métodos que aceitam payload
  let payload: Buffer | undefined;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const arrayBuf = await req.arrayBuffer();
    if (arrayBuf.byteLength > 0) {
      payload = Buffer.from(arrayBuf);
    }
  }

  const injected = await app.inject({
    method: req.method as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'OPTIONS',
    url: targetUrl,
    headers,
    payload,
  });

  // Reconstrói os cabeçalhos de resposta preservando múltiplos valores (ex.: Set-Cookie)
  const outHeaders = new Headers();
  for (const [key, val] of Object.entries(injected.headers)) {
    if (val === undefined) continue;
    if (Array.isArray(val)) {
      for (const v of val) outHeaders.append(key, String(v));
    } else {
      outHeaders.set(key, String(val));
    }
  }

  return new Response(new Uint8Array(injected.rawPayload), {
    status: injected.statusCode,
    headers: outHeaders,
  });
}
