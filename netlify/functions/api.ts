import { buildApp, type BuiltApp } from '../../apps/api/src/app.js';
import { loadConfig } from '../../apps/api/src/config.js';
import { createDatabase } from '../../apps/api/src/db/client.js';
import { runSeed, seedDemoSeriesIfEmpty } from '../../apps/api/src/db/seed.js';

let cachedAppPromise: Promise<BuiltApp> | null = null;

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

export default async function handler(req: Request): Promise<Response> {
  const { app } = await getApp();
  const url = new URL(req.url);
  const targetUrl = `${url.pathname}${url.search}`;

  const headers: Record<string, string> = {};
  req.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (lower !== 'host' && lower !== 'content-length') {
      headers[key] = value;
    }
  });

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
