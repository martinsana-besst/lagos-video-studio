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

export function registerLibraryRoutes(
  app: FastifyInstance,
  db: DatabaseClient,
  jwtSecret: string,
) {
  const requireAuth = buildRequireAuth(jwtSecret);

  // RF-O02: Biblioteca de identidades visuais reutilizáveis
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

  app.post('/api/libraries/brand-kits', { preHandler: requireAuth }, async (request, reply) => {
    const user = request.authUser!;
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

  // RF-O01: Biblioteca de templates reutilizáveis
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

  app.post('/api/libraries/templates', { preHandler: requireAuth }, async (request, reply) => {
    const user = request.authUser!;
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
