/**
 * Rotas das bibliotecas reutilizáveis de identidades visuais (Brand Kits) e templates (RF-O01 / RF-O02).
 *
 * Regras de negócio e segurança:
 * - Leitura autenticada (`requireAuth`): usuários comuns visualizam itens globais (`scopeProjectId` nulo) ou
 *   vinculados ao `projectId` informado; administradores globais (`isGlobalAdmin`) visualizam todos sem filtro.
 * - Escrita (`POST`): restrita exclusivamente a perfis com permissão `canCreateProjects` (Admin Lagos).
 * - Todo Brand Kit cadastrado passa pela trava obrigatória de co-branding duplo (`assertDualBranding`).
 */
import { desc, eq, isNull, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  assertDualBranding,
  BrandKitLibraryCreateSchema,
  canCreateProjects,
  isGlobalAdmin,
  TemplateLibraryCreateSchema,
} from '@lagos/shared';
import type { DatabaseClient } from '../db/client.js';
import { brandKitLibrary, templateLibrary } from '../db/schema.js';
import { buildRequireAuth } from '../middleware/auth.js';

/**
 * Registra as rotas de consulta e cadastro das bibliotecas globais de Brand Kits e Templates.
 */
export function registerLibraryRoutes(
  app: FastifyInstance,
  db: DatabaseClient,
  jwtSecret: string,
) {
  const requireAuth = buildRequireAuth(jwtSecret);

  // RF-O02: Lista identidades visuais reutilizáveis (globais, do projeto ou todas para Admin Lagos)
  app.get('/api/libraries/brand-kits', { preHandler: requireAuth }, async (request, reply) => {
    const query = (request.query || {}) as { projectId?: string };
    const rows = query.projectId
      ? await db
          .select()
          .from(brandKitLibrary)
          .where(or(isNull(brandKitLibrary.scopeProjectId), eq(brandKitLibrary.scopeProjectId, query.projectId)))
          .orderBy(desc(brandKitLibrary.createdAt))
      : isGlobalAdmin(request.authUser!)
        ? await db.select().from(brandKitLibrary).orderBy(desc(brandKitLibrary.createdAt))
        : await db
            .select()
            .from(brandKitLibrary)
            .where(isNull(brandKitLibrary.scopeProjectId))
            .orderBy(desc(brandKitLibrary.createdAt));

    return reply.send({ brandKits: rows });
  });

  // RF-O02: Cadastra nova identidade visual na biblioteca (restrito a Admin Lagos, com trava de co-branding duplo)
  app.post('/api/libraries/brand-kits', { preHandler: requireAuth }, async (request, reply) => {
    const user = request.authUser!;
    // Validação de permissão: apenas Administrador Lagos pode escrever na biblioteca
    if (!canCreateProjects(user)) {
      return reply.status(403).send({
        code: 'FORBIDDEN_LIBRARY_WRITE',
        message: 'Apenas Administrador Lagos pode cadastrar itens na biblioteca global.',
      });
    }

    const parsed = BrandKitLibraryCreateSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 'VALIDATION_ERROR', issues: parsed.error.issues });
    }

    // Trava obrigatória de co-branding (cliente + Lagos)
    assertDualBranding(parsed.data.brandKit);

    const [created] = await db
      .insert(brandKitLibrary)
      .values({
        name: parsed.data.name.trim(),
        description: parsed.data.description.trim(),
        scopeProjectId: parsed.data.scopeProjectId ?? null,
        brandKitJson: parsed.data.brandKit,
        isSystemDefault: false,
        createdBy: user.userId,
      })
      .returning();

    return reply.status(201).send({ brandKit: created });
  });

  // RF-O01: Lista templates reutilizáveis (globais, do projeto ou todos para Admin Lagos)
  app.get('/api/libraries/templates', { preHandler: requireAuth }, async (request, reply) => {
    const query = (request.query || {}) as { projectId?: string };
    const rows = query.projectId
      ? await db
          .select()
          .from(templateLibrary)
          .where(or(isNull(templateLibrary.scopeProjectId), eq(templateLibrary.scopeProjectId, query.projectId)))
          .orderBy(desc(templateLibrary.createdAt))
      : isGlobalAdmin(request.authUser!)
        ? await db.select().from(templateLibrary).orderBy(desc(templateLibrary.createdAt))
        : await db
            .select()
            .from(templateLibrary)
            .where(isNull(templateLibrary.scopeProjectId))
            .orderBy(desc(templateLibrary.createdAt));

    return reply.send({ templates: rows });
  });

  // RF-O01: Cadastra novo template reutilizável na biblioteca (restrito a Admin Lagos)
  app.post('/api/libraries/templates', { preHandler: requireAuth }, async (request, reply) => {
    const user = request.authUser!;
    // Validação de permissão: apenas Administrador Lagos pode cadastrar templates
    if (!canCreateProjects(user)) {
      return reply.status(403).send({
        code: 'FORBIDDEN_LIBRARY_WRITE',
        message: 'Apenas Administrador Lagos pode cadastrar templates na biblioteca.',
      });
    }

    const parsed = TemplateLibraryCreateSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 'VALIDATION_ERROR', issues: parsed.error.issues });
    }

    const [created] = await db
      .insert(templateLibrary)
      .values({
        name: parsed.data.name.trim(),
        description: parsed.data.description.trim(),
        scopeProjectId: parsed.data.scopeProjectId ?? null,
        visualStyle: parsed.data.visualStyle,
        supportedFormatsJson: parsed.data.supportedFormats,
        defaultScenesCount: parsed.data.defaultScenesCount,
        sceneStructureJson: parsed.data.sceneStructure,
        isSystemDefault: false,
        createdBy: user.userId,
      })
      .returning();

    return reply.status(201).send({ template: created });
  });
}
