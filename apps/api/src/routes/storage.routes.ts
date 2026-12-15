/**
 * Rotas de download autenticado de objetos armazenados no Storage por projeto (RNF-01).
 *
 * Regras de negócio e segurança:
 * - Exige autenticação (`requireAuth`) e acesso validado ao projeto (`requireProjectAccess`).
 * - Aplica trava estrita de isolamento por prefixo (`projects/<projectId>/`) e bloqueio de path traversal (`..`).
 */
import type { FastifyInstance } from 'fastify';
import type { DatabaseClient } from '../db/client.js';
import { buildRequireAuth } from '../middleware/auth.js';
import { buildRequireProjectAccess } from '../middleware/project-access.js';
import type { StorageProvider } from '../providers/storage.provider.js';

/**
 * Registra as rotas de leitura autenticada de artefatos no Storage isolados por projeto.
 */
export function registerStorageRoutes(
  app: FastifyInstance,
  db: DatabaseClient,
  jwtSecret: string,
  storage: StorageProvider,
) {
  const requireAuth = buildRequireAuth(jwtSecret);
  const requireProjectAccess = buildRequireProjectAccess(db);

  // Download autenticado com isolamento estrito por projeto (RNF-01)
  app.get(
    '/api/projects/:projectId/storage/object',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const { project } = request.projectAccess!;
      const { key } = request.query as { key?: string };
      if (!key) {
        return reply.status(400).send({ code: 'KEY_REQUIRED', message: 'Informe o parâmetro key.' });
      }

      // Trava de isolamento multi-tenant: impede acesso a arquivos de outros projetos ou traversal de diretório
      if (!key.startsWith(`projects/${project.id}/`) || key.includes('..')) {
        return reply.status(403).send({
          code: 'STORAGE_ISOLATION_VIOLATION',
          message: 'Acesso negado: arquivo não pertence a este projeto.',
        });
      }

      try {
        const buffer = await storage.getObjectBuffer(project.id, key);
        const contentType = key.endsWith('.mp4')
          ? 'video/mp4'
          : key.endsWith('.pdf')
            ? 'application/pdf'
            : 'application/octet-stream';
        return reply.header('Content-Type', contentType).send(buffer);
      } catch {
        return reply.status(404).send({ code: 'OBJECT_NOT_FOUND', message: 'Arquivo não encontrado.' });
      }
    },
  );
}
