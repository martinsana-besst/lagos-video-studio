/**
 * Cliente de banco de dados da plataforma Lagos utilizando Drizzle ORM.
 * Suporta conexão com PostgreSQL remoto via `pg.Pool` ou instância embarcada `PGlite`
 * (em memória ou persistida em disco), aplicando automaticamente o DDL de schema e políticas RLS.
 */
import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite, type PgliteDatabase } from 'drizzle-orm/pglite';
import { drizzle as drizzlePg, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema.js';
import { INIT_SCHEMA_AND_RLS_SQL } from './rls.js';

/**
 * Tipo unificado de cliente Drizzle suportando PGlite (local/testes) e NodePg (PostgreSQL).
 */
export type DatabaseClient = PgliteDatabase<typeof schema> | NodePgDatabase<typeof schema>;

/**
 * Manipulador retornado na inicialização do banco, expondo o cliente Drizzle e o método de fechamento.
 */
export interface DatabaseHandle {
  db: DatabaseClient;
  close: () => Promise<void>;
}

/**
 * Cria e inicializa a conexão com o banco de dados, executando o script idempotente
 * de criação de tabelas, roles e Row-Level Security antes de retornar o cliente Drizzle.
 */
export async function createDatabase(options: {
  databaseUrl?: string;
  pgliteDataDir?: string;
}): Promise<DatabaseHandle> {
  // Quando há DATABASE_URL configurada, utiliza PostgreSQL padrão via node-postgres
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

  // Caso contrário, utiliza PGlite embarcado em disco ou em memória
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
