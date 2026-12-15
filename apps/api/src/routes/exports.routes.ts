/**
 * Rotas de aprovação final humana, exportação para o Google Drive e entrega ao cliente.
 *
 * Regras de negócio e travas obrigatórias:
 * - Aprovação humana final obrigatória (`FINAL_VIDEO`) antes de qualquer exportação (RF-V04), restrita a `canApproveFinalVideo`.
 * - Validação de identidade visual dupla obrigatória (`assertDualBranding`).
 * - Bloqueio estrito de avatar cartoon/anime em projetos de clientes e em subpastas externas (`assertAvatarAllowedForProject`, `assertExportSubfolderAllowedForAvatar`).
 * - Roteamento automático por subpasta dentro da pasta raiz oficial do Google Drive (`resolveClientDriveSubfolderName` / `ensureClientSubfolder`).
 * - Entrega para a pasta do cliente (`deliver-to-client`) bloqueada para projetos internos ou produções com avatar cartoon (`assertClientFolderDeliveryAllowed`).
 * - Consultas e gravações protegidas por isolamento RLS (`withProjectContext`).
 */
import { desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  ApproveFinalVideoSchema,
  assertAvatarAllowedForProject,
  assertClientFolderDeliveryAllowed,
  assertDualBranding,
  assertExportAllowed,
  assertExportSubfolderAllowedForAvatar,
  buildStandardExportFilename,
  canApproveFinalVideo,
  canExportProduction,
  DeliverToClientSchema,
  DomainRuleError,
  OFFICIAL_DRIVE_ROOT_FOLDER_ID,
  resolveClientDriveSubfolderName,
  type AvatarMode,
  type OutputFormat,
  type Periodicity,
  type ProductionStatus,
} from '@lagos/shared';
import type { DatabaseClient } from '../db/client.js';
import { withProjectContext } from '../db/rls.js';
import {
  approvals,
  exportRecords,
  productions,
  projectConfigs,
  projects,
  renderJobs,
  scriptVersions,
  systemSettings,
} from '../db/schema.js';
import { buildRequireAuth } from '../middleware/auth.js';
import { buildRequireProjectAccess } from '../middleware/project-access.js';
import type { DriveProvider } from '../providers/drive.provider.js';
import type { StorageProvider } from '../providers/storage.provider.js';
import { recordHistory } from '../services/history.service.js';

/**
 * Registra as rotas de aprovação final de vídeo, exportação para a pasta única do Drive e entrega ao cliente.
 */
export function registerExportRoutes(
  app: FastifyInstance,
  db: DatabaseClient,
  jwtSecret: string,
  deps: {
    storage: StorageProvider;
    drive: DriveProvider;
  },
) {
  const requireAuth = buildRequireAuth(jwtSecret);
  const requireProjectAccess = buildRequireProjectAccess(db);

  // RF-V04: Aprovação humana final obrigatória antes da exportação
  app.post(
    '/api/projects/:projectId/productions/:productionId/approve-final-video',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;
      const { productionId } = request.params as { productionId: string };

      // Validação de permissão: apenas Aprovador ou Administrador do Projeto podem aprovar o vídeo final
      if (!canApproveFinalVideo(user, projectRole)) {
        return reply.status(403).send({
          code: 'FORBIDDEN_FINAL_APPROVAL',
          message: 'Apenas Aprovador ou Administrador do Projeto podem realizar a aprovação final (RF-V04).',
        });
      }

      const parsed = ApproveFinalVideoSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({
          code: 'VALIDATION_ERROR',
          message: 'Marque todas as confirmações de áudio, dados e marca para aprovar.',
          issues: parsed.error.issues,
        });
      }

      const result = await withProjectContext(db, project.id, async (tx) => {
        const [production] = await tx
          .select()
          .from(productions)
          .where(eq(productions.id, productionId))
          .limit(1);
        if (!production) return { error: 'NOT_FOUND' as const };

        const [renderJob] = await tx
          .select()
          .from(renderJobs)
          .where(eq(renderJobs.id, parsed.data.renderJobId))
          .limit(1);

        // Garante que a renderização esteja concluída e corresponda à versão atual do roteiro
        if (
          !renderJob ||
          renderJob.productionId !== productionId ||
          renderJob.status !== 'COMPLETED' ||
          renderJob.scriptVersionId !== production.currentScriptVersionId
        ) {
          return { error: 'RENDER_NOT_READY' as const };
        }

        const [approval] = await tx
          .insert(approvals)
          .values({
            projectId: project.id,
            productionId,
            stage: 'FINAL_VIDEO',
            scriptVersionId: renderJob.scriptVersionId,
            renderJobId: renderJob.id,
            decision: 'APPROVED',
            checklistJson: parsed.data.checklist,
            notes: parsed.data.notes ?? null,
            decidedBy: user.userId,
          })
          .returning();

        await tx
          .update(productions)
          .set({
            status: 'FINAL_APPROVED',
            currentRenderJobId: renderJob.id,
            updatedAt: new Date(),
          })
          .where(eq(productions.id, productionId));

        await recordHistory(tx, {
          projectId: project.id,
          productionId,
          actionType: 'FINAL_VIDEO_APPROVED',
          summary: `Vídeo final aprovado por ${user.name} (áudio, dados e identidade visual conferidos)`,
          details: {
            approvalId: approval.id,
            renderJobId: renderJob.id,
            checklist: parsed.data.checklist,
          },
          actor: user,
          actorProjectRole: projectRole,
        });

        return { approval };
      });

      if ('error' in result) {
        if (result.error === 'NOT_FOUND') {
          return reply.status(404).send({ code: 'PRODUCTION_NOT_FOUND', message: 'Produção não encontrada.' });
        }
        return reply.status(422).send({
          code: 'RENDER_NOT_READY',
          message: 'A aprovação final exige uma renderização concluída da versão atual do roteiro.',
        });
      }

      return reply.send(result);
    },
  );

  // RF-E01 / RF-E03 / RF-E04: Exporta a produção aprovada para subpasta específica dentro da pasta única no Google Drive
  app.post(
    '/api/projects/:projectId/productions/:productionId/export',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;
      const { productionId } = request.params as { productionId: string };

      // Validação de permissão por perfil para exportação
      if (!canExportProduction(user, projectRole)) {
        return reply.status(403).send({
          code: 'FORBIDDEN_EXPORT',
          message: 'Seu perfil não possui permissão para exportar vídeos.',
        });
      }

      const [settings] = await db
        .select()
        .from(systemSettings)
        .where(eq(systemSettings.id, 'default'))
        .limit(1);

      const snapshot = await withProjectContext(db, project.id, async (tx) => {
        const [production] = await tx
          .select()
          .from(productions)
          .where(eq(productions.id, productionId))
          .limit(1);
        if (!production) return null;

        const [cfg] = await tx
          .select()
          .from(projectConfigs)
          .where(eq(projectConfigs.projectId, project.id))
          .limit(1);

        const activeRenderJob = production.currentRenderJobId
          ? (
              await tx
                .select()
                .from(renderJobs)
                .where(eq(renderJobs.id, production.currentRenderJobId))
                .limit(1)
            )[0] ?? null
          : null;

        const scriptVersion = production.currentScriptVersionId
          ? (
              await tx
                .select()
                .from(scriptVersions)
                .where(eq(scriptVersions.id, production.currentScriptVersionId))
                .limit(1)
            )[0] ?? null
          : null;

        const approvalRows = await tx
          .select()
          .from(approvals)
          .where(eq(approvals.productionId, productionId))
          .orderBy(desc(approvals.decidedAt));

        const matchingFinalApproval =
          approvalRows.find(
            (a) =>
              a.stage === 'FINAL_VIDEO' &&
              a.decision === 'APPROVED' &&
              a.renderJobId === activeRenderJob?.id &&
              a.scriptVersionId === production.currentScriptVersionId,
          ) ?? null;

        return {
          production,
          cfg,
          activeRenderJob,
          scriptVersion,
          matchingFinalApproval,
        };
      });

      if (!snapshot) {
        return reply.status(404).send({ code: 'PRODUCTION_NOT_FOUND', message: 'Produção não encontrada.' });
      }

      const subfolderName = resolveClientDriveSubfolderName({
        slug: project.slug,
        clientName: project.clientName,
        name: project.name,
        isInternal: project.isInternal,
        driveSubfolderName: project.driveSubfolderName,
      });

      // Travas obrigatórias de domínio: co-branding duplo, permissão de avatar cartoon, roteamento de subpasta e aprovação final
      try {
        assertDualBranding(snapshot.cfg.brandKitJson);
        assertAvatarAllowedForProject({
          isInternalProject: project.isInternal,
          avatarMode: snapshot.production.avatarMode as AvatarMode,
          avatarEnabled: snapshot.cfg.avatarEnabled,
          allowInternalCartoonAvatar: snapshot.cfg.allowInternalCartoonAvatar,
          allowHeygenRealistic: snapshot.cfg.allowHeygenRealistic,
        });
        assertExportSubfolderAllowedForAvatar({
          isInternalProject: project.isInternal,
          avatarMode: snapshot.production.avatarMode as AvatarMode,
          targetSubfolderName: subfolderName,
        });
        assertExportAllowed({
          productionStatus: snapshot.production.status as ProductionStatus,
          currentScriptVersionId: snapshot.production.currentScriptVersionId,
          activeRenderJob: snapshot.activeRenderJob,
          finalApproval: snapshot.matchingFinalApproval,
        });
      } catch (err) {
        if (err instanceof DomainRuleError) {
          await withProjectContext(db, project.id, async (tx) => {
            await recordHistory(tx, {
              projectId: project.id,
              productionId,
              actionType: 'EXPORT_BLOCKED',
              summary: `Tentativa de exportação bloqueada: ${err.code}`,
              details: { reason: err.message },
              actor: user,
              actorProjectRole: projectRole,
            });
          });
          return reply.status(err.statusCode).send({ code: err.code, message: err.message });
        }
        throw err;
      }

      const activeRenderJob = snapshot.activeRenderJob!;
      const finalApproval = snapshot.matchingFinalApproval!;
      const versionNumber = snapshot.scriptVersion?.versionNumber ?? 1;
      const outputFormat = (activeRenderJob.outputFormat ?? snapshot.production.outputFormat ?? 'VIDEO') as OutputFormat;
      const avatarMode = (activeRenderJob.avatarMode ?? snapshot.production.avatarMode ?? 'NONE') as AvatarMode;

      const mp4Buffer = await deps.storage.getObjectBuffer(
        project.id,
        activeRenderJob.outputVideoStorageKey!,
      );

      const exportedFilename = buildStandardExportFilename({
        projectSlug: project.slug,
        clientName: project.clientName,
        referencePeriod: snapshot.production.referencePeriod,
        productionTitle: snapshot.production.title,
        versionNumber,
        periodicity: snapshot.production.periodicity as Periodicity,
        outputFormat,
      });

      const mimeType =
        outputFormat === 'POST'
          ? 'image/svg+xml'
          : outputFormat === 'CAROUSEL'
            ? 'application/json'
            : outputFormat === 'AUDIO'
              ? 'audio/wav'
              : 'video/mp4';

      // Garante a subpasta do cliente dentro da pasta raiz oficial (GOOGLE_DRIVE_ROOT_FOLDER_ID) e atualiza cache no projeto
      const rootFolderId =
        settings?.driveExportFolderId ||
        process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID ||
        OFFICIAL_DRIVE_ROOT_FOLDER_ID;
      const clientSubfolder = await deps.drive.ensureClientSubfolder({
        rootFolderId,
        subfolderName,
        cachedSubfolderId: project.resolvedDriveSubfolderId,
      });

      const projectPatch: {
        driveSubfolderName?: string;
        resolvedDriveSubfolderId?: string;
        clientDriveFolderId?: string;
      } = {};
      if (project.driveSubfolderName !== clientSubfolder.folderName) {
        projectPatch.driveSubfolderName = clientSubfolder.folderName;
      }
      if (project.resolvedDriveSubfolderId !== clientSubfolder.folderId) {
        projectPatch.resolvedDriveSubfolderId = clientSubfolder.folderId;
      }
      if (
        !project.isInternal &&
        (!project.clientDriveFolderId || project.clientDriveFolderId === rootFolderId)
      ) {
        projectPatch.clientDriveFolderId = clientSubfolder.folderId;
      }
      if (Object.keys(projectPatch).length > 0) {
        await db
          .update(projects)
          .set({ ...projectPatch, updatedAt: new Date() })
          .where(eq(projects.id, project.id));
      }

      const driveResult = await deps.drive.uploadExportedVideo({
        folderId: clientSubfolder.folderId,
        filename: exportedFilename,
        mp4Buffer,
        mimeType,
        metadata: {
          projectId: project.id,
          projectName: project.name,
          clientName: project.clientName,
          productionId,
          renderJobId: activeRenderJob.id,
          finalApprovalId: finalApproval.id,
          rootFolderId,
          subfolderName: clientSubfolder.folderName,
          outputFormat,
          avatarMode,
          coBrandingEnforced: true,
        },
      });

      const exportRecord = await withProjectContext(db, project.id, async (tx) => {
        const [record] = await tx
          .insert(exportRecords)
          .values({
            projectId: project.id,
            productionId,
            renderJobId: activeRenderJob.id,
            finalApprovalId: finalApproval.id,
            exportedFilename,
            outputFormat,
            avatarMode,
            driveFolderId: driveResult.driveFolderId,
            driveFileId: driveResult.driveFileId,
            driveWebViewLink: driveResult.driveWebViewLink,
            deliveryStatus: 'IN_COMPANY_FOLDER',
            exportedBy: user.userId,
          })
          .returning();

        await tx
          .update(productions)
          .set({ status: 'EXPORTED', updatedAt: new Date() })
          .where(eq(productions.id, productionId));

        await recordHistory(tx, {
          projectId: project.id,
          productionId,
          actionType: 'VIDEO_EXPORTED_TO_DRIVE',
          summary: `Exportação (${outputFormat}) enviada para subpasta "${clientSubfolder.folderName}" no Drive: ${exportedFilename}`,
          details: {
            exportRecordId: record.id,
            outputFormat,
            avatarMode,
            rootFolderId,
            subfolderName: clientSubfolder.folderName,
            driveFolderId: driveResult.driveFolderId,
            driveFileId: driveResult.driveFileId,
            providerMode: driveResult.providerMode,
          },
          actor: user,
          actorProjectRole: projectRole,
        });

        return record;
      });

      return reply.status(201).send({
        exportRecord,
        driveRouting: {
          rootFolderId,
          subfolderName: clientSubfolder.folderName,
          subfolderId: clientSubfolder.folderId,
          subfolderWebViewLink: clientSubfolder.webViewLink,
          createdSubfolder: Boolean(clientSubfolder.created),
        },
      });
    },
  );

  // RF-E06 a RF-E08 / RF-P06a: Move o arquivo exportado da pasta única para a pasta do cliente e dispara entrega
  app.post(
    '/api/projects/:projectId/productions/:productionId/deliver-to-client',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;
      const { productionId } = request.params as { productionId: string };

      // Validação de permissão por perfil para entrega ao cliente
      if (!canExportProduction(user, projectRole)) {
        return reply.status(403).send({
          code: 'FORBIDDEN_CLIENT_DELIVERY',
          message: 'Seu perfil não possui permissão para mover arquivos para a pasta do cliente.',
        });
      }

      const parsed = DeliverToClientSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.status(400).send({ code: 'VALIDATION_ERROR', issues: parsed.error.issues });
      }

      const snapshot = await withProjectContext(db, project.id, async (tx) => {
        const [production] = await tx
          .select()
          .from(productions)
          .where(eq(productions.id, productionId))
          .limit(1);
        if (!production) return null;

        const records = await tx
          .select()
          .from(exportRecords)
          .where(eq(exportRecords.productionId, productionId))
          .orderBy(desc(exportRecords.exportedAt));

        const record = parsed.data.exportRecordId
          ? records.find((r) => r.id === parsed.data.exportRecordId)
          : records[0];

        return { production, record: record ?? null };
      });

      if (!snapshot || !snapshot.record) {
        return reply.status(404).send({
          code: 'EXPORT_RECORD_NOT_FOUND',
          message: 'Realize a Exportação para a pasta única da empresa antes de enviar ao cliente.',
        });
      }

      const targetClientFolderId =
        parsed.data.targetClientFolderId?.trim() || project.clientDriveFolderId;
      const effectiveAvatarMode = (snapshot.record.avatarMode ||
        snapshot.production.avatarMode ||
        'NONE') as AvatarMode;

      // Trava obrigatória: bloqueia envio à pasta do cliente para projetos internos ou avatar cartoon/anime
      try {
        assertClientFolderDeliveryAllowed({
          isInternalProject: project.isInternal,
          avatarMode: effectiveAvatarMode,
          clientDriveFolderId: targetClientFolderId,
        });
      } catch (err) {
        if (err instanceof DomainRuleError) {
          await withProjectContext(db, project.id, async (tx) => {
            await recordHistory(tx, {
              projectId: project.id,
              productionId,
              actionType: 'CLIENT_DELIVERY_BLOCKED',
              summary: `Entrega para pasta do cliente bloqueada: ${err.code}`,
              details: { reason: err.message, avatarMode: effectiveAvatarMode },
              actor: user,
              actorProjectRole: projectRole,
            });
          });
          return reply.status(err.statusCode).send({ code: err.code, message: err.message });
        }
        throw err;
      }

      const moveResult = await deps.drive.moveExportToClientFolder({
        sourceFolderId: snapshot.record.driveFolderId,
        sourceFileId: snapshot.record.driveFileId,
        targetClientFolderId: targetClientFolderId!,
        filename: snapshot.record.exportedFilename,
        metadata: {
          projectId: project.id,
          clientName: project.clientName,
          productionId,
          recipientEmail: parsed.data.recipientEmail ?? null,
          notes: parsed.data.notes ?? null,
          deliveredBy: user.name,
        },
      });

      const updatedRecord = await withProjectContext(db, project.id, async (tx) => {
        const [updated] = await tx
          .update(exportRecords)
          .set({
            deliveryStatus: 'DELIVERED_TO_CLIENT',
            clientDriveFolderId: moveResult.clientDriveFolderId,
            clientDriveFileId: moveResult.clientDriveFileId,
            clientShareLink: moveResult.clientShareLink,
            deliveredBy: user.userId,
            deliveredAt: new Date(),
          })
          .where(eq(exportRecords.id, snapshot.record!.id))
          .returning();

        await recordHistory(tx, {
          projectId: project.id,
          productionId,
          actionType: 'CLIENT_DELIVERY_DISPATCHED',
          summary: `Arquivo movido para a pasta do cliente (${project.clientName}) e entrega disparada`,
          details: {
            exportRecordId: updated.id,
            clientDriveFolderId: moveResult.clientDriveFolderId,
            clientShareLink: moveResult.clientShareLink,
            recipientEmail: parsed.data.recipientEmail ?? null,
          },
          actor: user,
          actorProjectRole: projectRole,
        });

        return updated;
      });

      return reply.send({ exportRecord: updatedRecord });
    },
  );
}
