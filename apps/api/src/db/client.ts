import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite, type PgliteDatabase } from 'drizzle-orm/pglite';
import { drizzle as drizzlePg, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema.js';
import { INIT_SCHEMA_AND_RLS_SQL } from './rls.js';

export type DatabaseClient = PgliteDatabase<typeof schema> | NodePgDatabase<typeof schema>;

export interface DatabaseHandle {
  db: DatabaseClient;
  close: () => Promise<void>;
}

export async function createDatabase(options: {
  databaseUrl?: string;
  pgliteDataDir?: string;
}): Promise<DatabaseHandle> {
  if (options.databaseUrl) {
    const pool = new pg.Pool({ connectionString: options.databaseUrl });
    await pool.query(INIT_SCHEMA_AND_RLS_SQL);
    const db = drizzlePg(pool, { schema });
    return {
      db,
      close: async () => {
        await pool.end();
      },
    };
  }

  const target = options.pgliteDataDir ?? 'memory://';
  if (target !== 'memory://') {
    fs.mkdirSync(path.dirname(target), { recursive: true });
  }

  const pglite = new PGlite(target);
  await pglite.waitReady;
  await pglite.exec(INIT_SCHEMA_AND_RLS_SQL);
  const db = drizzlePglite(pglite, { schema });

  return {
    db,
    close: async () => {
      await pglite.close();
    },
  };
}
