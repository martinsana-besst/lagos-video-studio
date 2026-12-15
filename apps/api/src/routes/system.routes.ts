/**
 * Rotas globais de sistema e administração de usuários.
 *
 * Regras de negócio e segurança:
 * - `GET /api/system/voices` e `GET /api/system/settings`: leitura autenticada (`requireAuth`) de vozes PT-BR e pasta única do Drive.
 * - `PUT /api/system/settings`: atualização da pasta única no Google Drive restrita a `canConfigureDriveFolder` (Gestão de Projetos / Admin Lagos, RF-E04/RF-E05).
 * - `GET /api/admin/users`: listagem de usuários ativos restrita a `ADMIN_LAGOS` (`isGlobalAdmin`) ou `GESTAO_PROJETOS`.
 * - `POST /api/admin/users`: criação de usuários restrita exclusivamente a `ADMIN_LAGOS` (`isGlobalAdmin`).
 */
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
import { projectMemberships, systemSettings, users } from '../db/schema.js';
import { hashPassword } from '../lib/crypto.js';
import { buildRequireAuth } from '../middleware/auth.js';

/**
 * Registra as rotas globais de catálogo de vozes, configurações do sistema e gestão administrativa de usuários.
 */
export function registerSystemRoutes(
  app: FastifyInstance,
  db: DatabaseClient,
  jwtSecret: string,
) {
  const requireAuth = buildRequireAuth(jwtSecret);

  // Lista as vozes PT-BR pré-configuradas da ElevenLabs disponíveis para os projetos
  app.get('/api/system/voices', { preHandler: requireAuth }, async () => {
    return { voices: ELEVENLABS_PTBR_VOICES };
  });

  // Consulta configurações globais do sistema (pasta raiz do Drive e status da integração ElevenLabs)
  app.get('/api/system/settings', { preHandler: requireAuth }, async (_request, reply) => {
    const [settings] = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.id, 'default'))
      .limit(1);

    return reply.send({
      settings,
      integrations: {
        elevenLabsConfigured: Boolean(process.env.ELEVENLABS_API_KEY?.trim()),
      },
    });
  });

  // RF-E04 / RF-E05: Pasta única no Google Drive definida pela Gestão de Projetos / Admin
  app.put('/api/system/settings', { preHandler: requireAuth }, async (request, reply) => {
    const user = request.authUser!;
    // Validação de permissão: apenas Gestão de Projetos ou Admin Lagos configuram a pasta única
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

  // Lista usuários ativos enriquecidos com papel predominante (restrito a Admin Lagos ou Gestão de Projetos)
  app.get('/api/admin/users', { preHandler: requireAuth }, async (request, reply) => {
    // Validação de permissão administrativa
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
      .from(users)
      .where(eq(users.isActive, true));

    const memberships = await db
      .select({
        userId: projectMemberships.userId,
        role: projectMemberships.role,
      })
      .from(projectMemberships);

    const roleByUser = new Map<string, string>();
    for (const m of memberships) {
      if (!roleByUser.has(m.userId)) {
        roleByUser.set(m.userId, m.role);
      }
    }

    const roleWeight = (displayRole: string) =>
      displayRole === 'ADMIN_LAGOS' ? 0 : displayRole === 'GESTAO_PROJETOS' ? 1 : 2;

    const enriched = rows
      .map((u) => {
        const displayRole =
          u.globalRole === 'ADMIN_LAGOS' || u.globalRole === 'GESTAO_PROJETOS'
            ? u.globalRole
            : roleByUser.get(u.id) ?? 'ANALISTA';
        return { ...u, displayRole };
      })
      .sort((a, b) => roleWeight(a.displayRole) - roleWeight(b.displayRole));

    return reply.send({ users: enriched });
  });

  // Cria novo usuário com senha hash (restrito exclusivamente a Admin Lagos)
  app.post('/api/admin/users', { preHandler: requireAuth }, async (request, reply) => {
    // Validação de permissão: apenas Administrador Lagos pode criar contas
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
