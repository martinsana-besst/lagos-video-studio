/**
 * Rotas de gestão de projetos/clientes, dashboard de produções recentes, configurações e membros.
 *
 * Regras de negócio e segurança:
 * - Cadastro de novos projetos (`POST /api/projects`) restrito a Administrador Lagos (`canCreateProjects`),
 *   com suporte completo via configuração sem alteração de código (RF-N04 / RNF-04).
 * - Configurações e metadados (`PUT .../config`, `PATCH .../meta`, `POST .../members`) exigem `canConfigureProject`.
 * - Aplica trava obrigatória de co-branding duplo (`assertDualBranding`) e bloqueia avatar cartoon/anime
 *   em projetos de clientes externos (`!project.isInternal`, RF-P06a).
 * - Isolamento multi-tenant via RLS (`withProjectContext`) e filtro de `CLIENTE_VIEW` no dashboard recente.
 */
import { and, asc, desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  assertDualBranding,
  AssignMemberSchema,
  canConfigureProject,
  canCreateProjects,
  CreateProjectSchema,
  ELEVENLABS_PTBR_VOICES,
  isGlobalAdmin,
  ProjectConfigUpdateSchema,
  resolveClientDriveSubfolderName,
  type ProjectRole,
  UpdateProjectMetaSchema,
} from '@lagos/shared';
import type { DatabaseClient } from '../db/client.js';
import { withProjectContext } from '../db/rls.js';
import {
  brandKitLibrary,
  productions,
  projectConfigs,
  projectMemberships,
  projects,
  projectSpreadsheetMappings,
  templateLibrary,
  users,
} from '../db/schema.js';
import { DEFAULT_SPREADSHEET_MAPPING } from '../db/seed.js';
import { buildRequireAuth } from '../middleware/auth.js';
import { buildRequireProjectAccess } from '../middleware/project-access.js';
import { recordHistory } from '../services/history.service.js';

/**
 * Registra as rotas de projetos, dashboard de produções recentes, configurações de identidade/voz/regras e membros.
 */
export function registerProjectRoutes(
  app: FastifyInstance,
  db: DatabaseClient,
  jwtSecret: string,
) {
  const requireAuth = buildRequireAuth(jwtSecret);
  const requireProjectAccess = buildRequireProjectAccess(db);

  // RF-N02 / RF-N05: Lista apenas os projetos autorizados ao usuário
  app.get('/api/projects', { preHandler: requireAuth }, async (request, reply) => {
    const user = request.authUser!;

    if (isGlobalAdmin(user)) {
      const allProjects = await db.select().from(projects).orderBy(asc(projects.createdAt));
      const enriched = await Promise.all(
        allProjects.map(async (proj) => {
          const [cfg] = await withProjectContext(db, proj.id, (tx) =>
            tx.select().from(projectConfigs).where(eq(projectConfigs.projectId, proj.id)).limit(1),
          );
          return { ...proj, role: 'PROJECT_ADMIN' as ProjectRole, config: cfg ?? null };
        }),
      );
      return reply.send({ projects: enriched });
    }

    const memberships = await db
      .select({
        project: projects,
        role: projectMemberships.role,
      })
      .from(projectMemberships)
      .innerJoin(projects, eq(projectMemberships.projectId, projects.id))
      .where(eq(projectMemberships.userId, user.userId));

    const enriched = await Promise.all(
      memberships.map(async (m) => {
        const [cfg] = await withProjectContext(db, m.project.id, (tx) =>
          tx
            .select()
            .from(projectConfigs)
            .where(eq(projectConfigs.projectId, m.project.id))
            .limit(1),
        );
        return {
          ...m.project,
          role: m.role as ProjectRole,
          config: cfg ?? null,
        };
      }),
    );

    return reply.send({ projects: enriched });
  });

  // RF-N02: Últimas produções apenas dos projetos autorizados ao usuário (isolado por RLS!)
  app.get('/api/dashboard/recent-productions', { preHandler: requireAuth }, async (request, reply) => {
    const user = request.authUser!;
    const query = (request.query || {}) as { limit?: string };
    const maxItems = Math.min(100, Math.max(1, Number(query.limit) || 10));
    const perProjectLimit = maxItems > 10 ? 25 : 5;

    let allowedProjects: Array<{ id: string; name: string; slug: string; role: string }> = [];
    if (isGlobalAdmin(user)) {
      const rows = await db
        .select({ id: projects.id, name: projects.name, slug: projects.slug })
        .from(projects)
        .orderBy(asc(projects.createdAt));
      allowedProjects = rows.map((r) => ({ ...r, role: 'PROJECT_ADMIN' }));
    } else {
      const rows = await db
        .select({ id: projects.id, name: projects.name, slug: projects.slug, role: projectMemberships.role })
        .from(projectMemberships)
        .innerJoin(projects, eq(projectMemberships.projectId, projects.id))
        .where(eq(projectMemberships.userId, user.userId));
      allowedProjects = rows;
    }

    const recent: Array<typeof productions.$inferSelect & { projectName: string; projectSlug: string }> = [];
    for (const proj of allowedProjects) {
      const prods = await withProjectContext(db, proj.id, (tx) =>
        tx.select().from(productions).orderBy(desc(productions.updatedAt)).limit(perProjectLimit),
      );
      for (const p of prods) {
        if (proj.role === 'CLIENTE_VIEW' && p.status !== 'FINAL_APPROVED' && p.status !== 'EXPORTED') {
          continue;
        }
        recent.push({ ...p, projectName: proj.name, projectSlug: proj.slug });
      }
    }

    recent.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    return reply.send({ productions: recent.slice(0, maxItems) });
  });

  // RF-N04 / RNF-04: Cadastro de novo cliente/projeto por configuração, sem alteração de código
  app.post('/api/projects', { preHandler: requireAuth }, async (request, reply) => {
    const user = request.authUser!;
    if (!canCreateProjects(user)) {
      return reply.status(403).send({
        code: 'FORBIDDEN_CREATE_PROJECT',
        message: 'Apenas Administrador Lagos pode cadastrar novos projetos/clientes.',
      });
    }

    const parsed = CreateProjectSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 'VALIDATION_ERROR', issues: parsed.error.issues });
    }

    const data = parsed.data;
    const [existing] = await db
      .select()
      .from(projects)
      .where(eq(projects.slug, data.slug))
      .limit(1);
    if (existing) {
      return reply.status(409).send({ code: 'SLUG_EXISTS', message: 'Slug de projeto já existe.' });
    }

    const [createdProject] = await db
      .insert(projects)
      .values({
        slug: data.slug,
        name: data.name.trim(),
        clientName: data.clientName.trim(),
        categoryLabel: data.categoryLabel.trim(),
        description: data.description.trim(),
        isInternal: data.isInternal,
        status: data.status,
        clientDriveFolderId: data.clientDriveFolderId ?? null,
        driveSubfolderName: resolveClientDriveSubfolderName({
          slug: data.slug,
          clientName: data.clientName,
          name: data.name,
          isInternal: data.isInternal,
        }),
        pendingFieldsJson: data.pendingFields,
      })
      .returning();

    const defaultVoice = ELEVENLABS_PTBR_VOICES[0];
    let resolvedBrandKit = data.brandKit;
    if (!resolvedBrandKit && data.brandKitId) {
      const [libKit] = await db
        .select()
        .from(brandKitLibrary)
        .where(eq(brandKitLibrary.id, data.brandKitId))
        .limit(1);
      if (libKit) {
        resolvedBrandKit = {
          ...libKit.brandKitJson,
          clientLogoText: data.clientName.toUpperCase(),
          footerText: `${data.clientName} × Lagos Data Intelligence`,
          coBrandingEnforced: true as const,
        };
      }
    }

    const brandKit = resolvedBrandKit ?? {
      clientLogoText: data.clientName.toUpperCase(),
      primaryColor: '#191F6C',
      secondaryColor: '#0F172A',
      accentColor: '#00D2D3',
      backgroundColor: '#121652',
      headingFont: 'Space Grotesk',
      bodyFont: 'Inter',
      footerText: `${data.clientName} × Lagos Data Intelligence`,
      coBrandingEnforced: true as const,
    };

    // Trava obrigatória de co-branding duplo (cliente + Lagos)
    assertDualBranding(brandKit);

    let templateStyles = data.allowedStyles;
    let templateDefaultStyle = data.defaultStyle;
    let templateFormats = data.allowedFormats;
    if (data.templateId) {
      const [tpl] = await db
        .select()
        .from(templateLibrary)
        .where(eq(templateLibrary.id, data.templateId))
        .limit(1);
      if (tpl) {
        if (!templateStyles.includes(tpl.visualStyle as (typeof templateStyles)[number])) {
          templateStyles = [tpl.visualStyle as (typeof templateStyles)[number], ...templateStyles];
        }
        templateDefaultStyle = tpl.visualStyle as typeof templateDefaultStyle;
        if (tpl.supportedFormatsJson.length > 0 && data.allowedFormats.length === 1 && data.allowedFormats[0] === 'VIDEO') {
          templateFormats = tpl.supportedFormatsJson as typeof templateFormats;
        }
      }
    }

    await withProjectContext(db, createdProject.id, async (tx) => {
      await tx.insert(projectConfigs).values({
        projectId: createdProject.id,
        brandKitJson: brandKit,
        enabledPeriodicities: data.enabledPeriodicities,
        defaultPeriodicity: data.defaultPeriodicity,
        allowedStyles: templateStyles,
        defaultStyle: templateDefaultStyle,
        allowedFormats: templateFormats,
        defaultFormat: data.defaultFormat,
        defaultAspectRatio: '16:9',
        voiceConfigJson: {
          voiceId: defaultVoice.voiceId,
          voiceName: defaultVoice.label,
          accent: defaultVoice.accent,
          gender: defaultVoice.gender,
          stability: 0.55,
          similarityBoost: 0.8,
          glossary: [data.clientName, 'Lagos'],
          autoDucking: true,
        },
        validationRulesJson: [
          { code: 'REQUIRED_PERIOD', label: 'Período analisado identificado', enabled: true, severity: 'BLOCKING' },
          { code: 'SENTIMENT_SUM_100', label: 'Sentimento 100% consistente', enabled: true, severity: 'BLOCKING' },
          { code: 'MIN_INDICATORS_COUNT', label: 'Indicadores mínimos extraídos', enabled: true, severity: 'BLOCKING', minCount: 3 },
          { code: 'SOURCE_TRACEABILITY', label: 'Rastreabilidade por página do PDF', enabled: true, severity: 'BLOCKING' },
        ],
        avatarEnabled: data.isInternal,
        allowInternalCartoonAvatar: data.isInternal,
        allowHeygenRealistic: false,
        incompletePeriodPolicy: 'WARN_AND_CONFIRM',
        brandKitId: data.brandKitId ?? null,
        templateId: data.templateId ?? null,
        updatedBy: user.userId,
      });

      await tx.insert(projectSpreadsheetMappings).values({
        projectId: createdProject.id,
        mappingJson: DEFAULT_SPREADSHEET_MAPPING,
        updatedBy: user.userId,
      });

      await recordHistory(tx, {
        projectId: createdProject.id,
        actionType: 'PROJECT_CONFIG_UPDATED',
        summary: `Projeto ${createdProject.name} criado por configuração (sem alteração de código)`,
        details: { slug: createdProject.slug, clientName: createdProject.clientName },
        actor: user,
        actorProjectRole: 'PROJECT_ADMIN',
      });
    });

    return reply.status(201).send({ project: createdProject });
  });

  // Consulta os detalhes, papel do usuário e configurações do projeto (isolamento RLS)
  app.get(
    '/api/projects/:projectId',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const { project, projectRole } = request.projectAccess!;
      const [config] = await withProjectContext(db, project.id, (tx) =>
        tx.select().from(projectConfigs).where(eq(projectConfigs.projectId, project.id)).limit(1),
      );
      return reply.send({ project, role: projectRole, config });
    },
  );

  // Atualizar metadados do projeto (ex.: ativar projeto 'A definir', pasta do cliente, pendingFields)
  app.patch(
    '/api/projects/:projectId/meta',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;
      // Validação de permissão: apenas Administrador do Projeto ou Admin Lagos alteram metadados
      if (!canConfigureProject(user, projectRole)) {
        return reply.status(403).send({
          code: 'FORBIDDEN_PROJECT_META',
          message: 'Apenas Administrador do Projeto ou Admin Lagos podem atualizar metadados do projeto.',
        });
      }

      const parsed = UpdateProjectMetaSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ code: 'VALIDATION_ERROR', issues: parsed.error.issues });
      }

      const patch: Record<string, unknown> = { updatedAt: new Date() };
      if (parsed.data.name !== undefined) patch.name = parsed.data.name.trim();
      if (parsed.data.clientName !== undefined) patch.clientName = parsed.data.clientName.trim();
      if (parsed.data.categoryLabel !== undefined) patch.categoryLabel = parsed.data.categoryLabel.trim();
      if (parsed.data.description !== undefined) patch.description = parsed.data.description.trim();
      if (parsed.data.status !== undefined) patch.status = parsed.data.status;
      if (parsed.data.clientDriveFolderId !== undefined) patch.clientDriveFolderId = parsed.data.clientDriveFolderId;
      if (parsed.data.pendingFields !== undefined) patch.pendingFieldsJson = parsed.data.pendingFields;

      const [updatedProject] = await db
        .update(projects)
        .set(patch)
        .where(eq(projects.id, project.id))
        .returning();

      await withProjectContext(db, project.id, async (tx) => {
        await recordHistory(tx, {
          projectId: project.id,
          actionType: 'PROJECT_META_UPDATED',
          summary: `Metadados do projeto ${updatedProject.name} atualizados (status: ${updatedProject.status})`,
          details: patch,
          actor: user,
          actorProjectRole: projectRole,
        });
      });

      return reply.send({ project: updatedProject });
    },
  );

  // RF-N03: Atualizar configurações do projeto (identidade visual, periodicidade, voz, estilo, formatos, avatar, regras)
  app.put(
    '/api/projects/:projectId/config',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;
      // Validação de permissão: apenas Administrador do Projeto ou Admin Lagos alteram configurações
      if (!canConfigureProject(user, projectRole)) {
        return reply.status(403).send({
          code: 'FORBIDDEN_PROJECT_CONFIG',
          message: 'Apenas Administrador do Projeto ou Admin Lagos podem alterar configurações.',
        });
      }

      const parsed = ProjectConfigUpdateSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ code: 'VALIDATION_ERROR', issues: parsed.error.issues });
      }

      const data = parsed.data;
      // Trava obrigatória de co-branding duplo
      assertDualBranding(data.brandKit);

      // Trava obrigatória: avatar cartoon/anime é exclusivo de projetos internos da Lagos (RF-P06a)
      if (data.allowInternalCartoonAvatar && !project.isInternal) {
        return reply.status(403).send({
          code: 'INTERNAL_AVATAR_FORBIDDEN_FOR_CLIENT',
          message: 'Avatar cartoon/anime não pode ser habilitado em projetos de clientes (RF-P06a).',
        });
      }

      const updated = await withProjectContext(db, project.id, async (tx) => {
        const [cfg] = await tx
          .update(projectConfigs)
          .set({
            brandKitJson: data.brandKit,
            enabledPeriodicities: data.enabledPeriodicities,
            defaultPeriodicity: data.defaultPeriodicity,
            allowedStyles: data.allowedStyles,
            defaultStyle: data.defaultStyle,
            allowedFormats: data.allowedFormats,
            defaultFormat: data.defaultFormat,
            defaultAspectRatio: data.defaultAspectRatio,
            voiceConfigJson: data.voiceConfig,
            validationRulesJson: data.validationRules,
            avatarEnabled: data.avatarEnabled,
            allowInternalCartoonAvatar: data.allowInternalCartoonAvatar,
            allowHeygenRealistic: data.allowHeygenRealistic,
            heygenAvatarId: data.heygenAvatarId ?? null,
            editingMode: data.editingMode,
            ricModePaused: data.ricModePaused,
            clientDirectLoginEnabled: data.clientDirectLoginEnabled,
            incompletePeriodPolicy: data.incompletePeriodPolicy,
            brandKitId: data.brandKitId ?? null,
            templateId: data.templateId ?? null,
            updatedBy: user.userId,
            updatedAt: new Date(),
          })
          .where(eq(projectConfigs.projectId, project.id))
          .returning();

        await recordHistory(tx, {
          projectId: project.id,
          actionType: 'PROJECT_CONFIG_UPDATED',
          summary: `Configurações de identidade visual, voz e estilo do projeto ${project.name} atualizadas`,
          details: {
            defaultStyle: data.defaultStyle,
            voiceName: data.voiceConfig.voiceName,
            defaultPeriodicity: data.defaultPeriodicity,
          },
          actor: user,
          actorProjectRole: projectRole,
        });

        return cfg;
      });

      return reply.send({ config: updated });
    },
  );

  // RF-N05: Gerenciar membros e permissões do projeto
  app.get(
    '/api/projects/:projectId/members',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const { project } = request.projectAccess!;
      const rows = await db
        .select({
          membershipId: projectMemberships.id,
          role: projectMemberships.role,
          userId: users.id,
          name: users.name,
          email: users.email,
          globalRole: users.globalRole,
        })
        .from(projectMemberships)
        .innerJoin(users, eq(projectMemberships.userId, users.id))
        .where(eq(projectMemberships.projectId, project.id));

      return reply.send({ members: rows });
    },
  );

  app.post(
    '/api/projects/:projectId/members',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;
      // Validação de permissão: gerenciamento de membros exige perfil configurador do projeto
      if (!canConfigureProject(user, projectRole)) {
        return reply.status(403).send({
          code: 'FORBIDDEN_MEMBERS_MANAGE',
          message: 'Sem permissão para gerenciar membros deste projeto.',
        });
      }

      const parsed = AssignMemberSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ code: 'VALIDATION_ERROR', issues: parsed.error.issues });
      }

      const existing = await db
        .select()
        .from(projectMemberships)
        .where(
          and(
            eq(projectMemberships.projectId, project.id),
            eq(projectMemberships.userId, parsed.data.userId),
          ),
        )
        .limit(1);

      if (existing.length > 0) {
        const [updated] = await db
          .update(projectMemberships)
          .set({ role: parsed.data.role })
          .where(eq(projectMemberships.id, existing[0].id))
          .returning();
        return reply.send({ membership: updated });
      }

      const [created] = await db
        .insert(projectMemberships)
        .values({
          projectId: project.id,
          userId: parsed.data.userId,
          role: parsed.data.role,
        })
        .returning();

      return reply.status(201).send({ membership: created });
    },
  );
}
