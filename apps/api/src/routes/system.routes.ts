import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  canConfigureDriveFolder,
  CreateUserSchema,
  ELEVENLABS_PTBR_VOICES,
  isGlobalAdmin,
  SystemSettingsUpdateSchema,
} from '@lagos/shared';
import type { DatabaseClient } from '../db/client.js';
import { systemSettings, users } from '../db/schema.js';
import { hashPassword } from '../lib/crypto.js';
import { buildRequireAuth } from '../middleware/auth.js';

export function registerSystemRoutes(
  app: FastifyInstance,
  db: DatabaseClient,
  jwtSecret: string,
) {
  const requireAuth = buildRequireAuth(jwtSecret);

  app.get('/api/system/voices', { preHandler: requireAuth }, async () => {
    return { voices: ELEVENLABS_PTBR_VOICES };
  });

  app.get('/api/system/settings', { preHandler: requireAuth }, async (_request, reply) => {
    const [settings] = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.id, 'default'))
      .limit(1);

    return reply.send({ settings });
  });

  // RF-E04 / RF-E05: Pasta única no Google Drive definida pela Gestão de Projetos / Admin
  app.put('/api/system/settings', { preHandler: requireAuth }, async (request, reply) => {
    const user = request.authUser!;
    if (!canConfigureDriveFolder(user)) {
      return reply.status(403).send({
        code: 'FORBIDDEN_DRIVE_SETTINGS',
        message: 'Apenas Gestão de Projetos ou Administrador Lagos podem alterar a pasta única do Drive.',
      });
    }

    const parsed = SystemSettingsUpdateSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 'VALIDATION_ERROR', issues: parsed.error.issues });
    }

    const [updated] = await db
      .update(systemSettings)
      .set({
        driveExportFolderId: parsed.data.driveExportFolderId.trim(),
        driveExportFolderName: parsed.data.driveExportFolderName.trim(),
        updatedBy: user.userId,
        updatedAt: new Date(),
      })
      .where(eq(systemSettings.id, 'default'))
      .returning();

    return reply.send({ settings: updated });
  });

  app.get('/api/admin/users', { preHandler: requireAuth }, async (request, reply) => {
    if (!isGlobalAdmin(request.authUser!) && request.authUser!.globalRole !== 'GESTAO_PROJETOS') {
      return reply.status(403).send({ code: 'FORBIDDEN', message: 'Acesso restrito à administração.' });
    }

    const rows = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        globalRole: users.globalRole,
        isActive: users.isActive,
        createdAt: users.createdAt,
      })
      .from(users);

    return reply.send({ users: rows });
  });

  app.post('/api/admin/users', { preHandler: requireAuth }, async (request, reply) => {
    if (!isGlobalAdmin(request.authUser!)) {
      return reply.status(403).send({ code: 'FORBIDDEN', message: 'Apenas Administrador Lagos cria usuários.' });
    }

    const parsed = CreateUserSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 'VALIDATION_ERROR', issues: parsed.error.issues });
    }

    const [created] = await db
      .insert(users)
      .values({
        name: parsed.data.name.trim(),
        email: parsed.data.email.toLowerCase().trim(),
        passwordHash: hashPassword(parsed.data.password),
        globalRole: parsed.data.globalRole,
      })
      .returning();

    return reply.status(201).send({
      user: {
        id: created.id,
        name: created.name,
        email: created.email,
        globalRole: created.globalRole,
      },
    });
  });
}
