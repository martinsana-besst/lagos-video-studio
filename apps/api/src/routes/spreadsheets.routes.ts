/**
 * Rotas de configuração, geração de modelo, conexão com Google Sheets e importação/validação de planilhas.
 *
 * Regras de negócio e segurança:
 * - Todos os endpoints exigem autenticação (`requireAuth`), acesso ao projeto (`requireProjectAccess`) e isolamento RLS (`withProjectContext`).
 * - Configuração de mapeamento (`PUT .../spreadsheet-mapping`) e autorização de links Google Sheets (`POST .../sheet-connections`)
 *   são restritas a Administrador do Projeto ou Admin Lagos (`canConfigureProject`).
 * - Upload de arquivos `.xlsx`/`.csv`, importação do Google Sheets e confirmação de avisos exigem `canEditProduction`.
 * - Conexões Google Sheets são estritamente vinculadas à lista autorizada do projeto (RF-D01c).
 * - Importações com status `INVALID_BLOCKED` retornam HTTP 422 e impedem avanço para geração de roteiro.
 */
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  canConfigureProject,
  canEditProduction,
  extractGoogleSpreadsheetId,
  ImportGoogleSheetSchema,
  SheetConnectionCreateSchema,
  SpreadsheetMappingSchema,
  type SpreadsheetMapping,
} from '@lagos/shared';
import type { DatabaseClient } from '../db/client.js';
import { withProjectContext } from '../db/rls.js';
import {
  productions,
  projectSheetConnections,
  projectSpreadsheetMappings,
  spreadsheetImports,
} from '../db/schema.js';
import { DEFAULT_SPREADSHEET_MAPPING } from '../db/seed.js';
import { buildRequireAuth } from '../middleware/auth.js';
import { buildRequireProjectAccess } from '../middleware/project-access.js';
import type { AiProvider } from '../providers/ai.provider.js';
import type { GoogleSheetsProvider } from '../providers/google-sheets.provider.js';
import {
  generateSpreadsheetTemplate,
  parseCsvBuffer,
  parseXlsxBuffer,
} from '../providers/spreadsheet.provider.js';
import type { StorageProvider } from '../providers/storage.provider.js';
import { rebuildProductionSourcesAndAnalytics } from '../services/consolidation.service.js';
import { recordHistory } from '../services/history.service.js';
import { validateParsedWorkbook } from '../services/spreadsheet-validation.service.js';

/**
 * Registra as rotas de mapeamento de planilhas, download de modelo padrão, conexões Google Sheets e importação de dados.
 */
export function registerSpreadsheetRoutes(
  app: FastifyInstance,
  db: DatabaseClient,
  jwtSecret: string,
  deps: {
    storage: StorageProvider;
    ai: AiProvider;
    sheets: GoogleSheetsProvider;
  },
) {
  const requireAuth = buildRequireAuth(jwtSecret);
  const requireProjectAccess = buildRequireProjectAccess(db);

  // RF-D01d: Consultar mapeamento de planilha do projeto
  app.get(
    '/api/projects/:projectId/spreadsheet-mapping',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const { project } = request.projectAccess!;
      const mappingRow = await withProjectContext(db, project.id, async (tx) => {
        const [row] = await tx
          .select()
          .from(projectSpreadsheetMappings)
          .where(eq(projectSpreadsheetMappings.projectId, project.id))
          .limit(1);
        return row;
      });

      return reply.send({
        mapping: mappingRow?.mappingJson ?? DEFAULT_SPREADSHEET_MAPPING,
      });
    },
  );

  // RF-D01d: Administrador configura abas e colunas esperadas por projeto
  app.put(
    '/api/projects/:projectId/spreadsheet-mapping',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;

      // Validação de permissão: apenas Administrador do Projeto ou Admin Lagos configuram o mapeamento
      if (!canConfigureProject(user, projectRole)) {
        return reply.status(403).send({
          code: 'FORBIDDEN_SPREADSHEET_MAPPING',
          message: 'Apenas Administrador do Projeto ou Admin Lagos podem configurar o mapeamento.',
        });
      }

      const parsed = SpreadsheetMappingSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ code: 'VALIDATION_ERROR', issues: parsed.error.issues });
      }

      const saved = await withProjectContext(db, project.id, async (tx) => {
        const existing = await tx
          .select()
          .from(projectSpreadsheetMappings)
          .where(eq(projectSpreadsheetMappings.projectId, project.id))
          .limit(1);

        let row;
        if (existing.length > 0) {
          [row] = await tx
            .update(projectSpreadsheetMappings)
            .set({
              mappingJson: parsed.data,
              updatedBy: user.userId,
              updatedAt: new Date(),
            })
            .where(eq(projectSpreadsheetMappings.projectId, project.id))
            .returning();
        } else {
          [row] = await tx
            .insert(projectSpreadsheetMappings)
            .values({
              projectId: project.id,
              mappingJson: parsed.data,
              updatedBy: user.userId,
            })
            .returning();
        }

        await recordHistory(tx, {
          projectId: project.id,
          actionType: 'PROJECT_CONFIG_UPDATED',
          summary: `Mapeamento padrão de planilha atualizado (aba "${parsed.data.sheetName}", modo ${parsed.data.inputMode})`,
          details: { mapping: parsed.data },
          actor: user,
          actorProjectRole: projectRole,
        });

        return row;
      });

      return reply.send({ mapping: saved.mappingJson });
    },
  );

  // RF-D01d: Download do Modelo Padrão de Planilha (.xlsx ou .csv) por cliente
  app.get(
    '/api/projects/:projectId/spreadsheet-template',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const { project } = request.projectAccess!;
      const query = request.query as { format?: string };
      const format = query.format === 'csv' ? 'csv' : 'xlsx';

      const mappingRow = await withProjectContext(db, project.id, async (tx) => {
        const [row] = await tx
          .select()
          .from(projectSpreadsheetMappings)
          .where(eq(projectSpreadsheetMappings.projectId, project.id))
          .limit(1);
        return row;
      });

      const mapping = mappingRow?.mappingJson ?? DEFAULT_SPREADSHEET_MAPPING;
      const buf = await generateSpreadsheetTemplate({
        mapping,
        format,
        clientName: project.clientName,
      });

      const ext = format === 'csv' ? 'csv' : 'xlsx';
      const contentType =
        format === 'csv'
          ? 'text/csv; charset=utf-8'
          : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

      return reply
        .header('Content-Type', contentType)
        .header(
          'Content-Disposition',
          `attachment; filename="${project.slug}_modelo_padrao.${ext}"`,
        )
        .send(buf);
    },
  );

  // RF-D01c: Lista conexões autorizadas do Google Sheets restritas ao projeto
  app.get(
    '/api/projects/:projectId/sheet-connections',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const { project } = request.projectAccess!;
      const connections = await withProjectContext(db, project.id, (tx) =>
        tx.select().from(projectSheetConnections).where(eq(projectSheetConnections.projectId, project.id)),
      );
      return reply.send({ connections });
    },
  );

  // RF-D01c: Autoriza novo link/ID de planilha Google Sheets para uso exclusivo no projeto
  app.post(
    '/api/projects/:projectId/sheet-connections',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;

      // Validação de permissão: apenas Administrador do Projeto ou Admin Lagos autorizam links externos
      if (!canConfigureProject(user, projectRole)) {
        return reply.status(403).send({
          code: 'FORBIDDEN_SHEET_CONNECTION',
          message: 'Apenas Administrador do Projeto ou Admin Lagos podem autorizar links do Google Sheets.',
        });
      }

      const parsed = SheetConnectionCreateSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ code: 'VALIDATION_ERROR', issues: parsed.error.issues });
      }

      const spreadsheetId = extractGoogleSpreadsheetId(parsed.data.spreadsheetIdOrUrl);
      if (!spreadsheetId) {
        return reply.status(400).send({
          code: 'INVALID_SHEET_URL',
          message: 'Link ou ID do Google Sheets inválido.',
        });
      }

      const created = await withProjectContext(db, project.id, async (tx) => {
        const [conn] = await tx
          .insert(projectSheetConnections)
          .values({
            projectId: project.id,
            spreadsheetId,
            label: parsed.data.label.trim(),
            sheetUrl: parsed.data.spreadsheetIdOrUrl.includes('http')
              ? parsed.data.spreadsheetIdOrUrl.trim()
              : `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
            tabName: parsed.data.tabName.trim(),
            createdBy: user.userId,
          })
          .returning();
        return conn;
      });

      return reply.status(201).send({ connection: created });
    },
  );

  // RF-D01b / RF-D01e / RF-D01g: Upload de planilha .xlsx ou .csv
  app.post(
    '/api/projects/:projectId/productions/:productionId/spreadsheets',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;
      const { productionId } = request.params as { productionId: string };
      const query = request.query as { dayOfWeek?: string };

      // Validação de permissão para upload de planilhas
      if (!canEditProduction(user, projectRole)) {
        return reply.status(403).send({ code: 'FORBIDDEN_UPLOAD', message: 'Sem permissão para enviar planilhas.' });
      }

      const file = await request.file();
      if (!file) {
        return reply.status(400).send({ code: 'FILE_REQUIRED', message: 'Envie um arquivo .xlsx ou .csv.' });
      }

      const filename = file.filename || 'planilha.xlsx';
      const lower = filename.toLowerCase();
      const isCsv = lower.endsWith('.csv');
      const isXlsx = lower.endsWith('.xlsx');

      if (!isCsv && !isXlsx) {
        return reply.status(400).send({
          code: 'UNSUPPORTED_SPREADSHEET_FORMAT',
          message: 'Formato não suportado. Envie arquivos .xlsx ou .csv.',
        });
      }

      const buffer = await file.toBuffer();
      if (buffer.length === 0) {
        return reply.status(400).send({ code: 'EMPTY_FILE', message: 'Arquivo de planilha vazio.' });
      }

      const explicitDayOfWeek = query.dayOfWeek ? Number(query.dayOfWeek) : null;
      if (explicitDayOfWeek !== null && (Number.isNaN(explicitDayOfWeek) || explicitDayOfWeek < 1 || explicitDayOfWeek > 7)) {
        return reply.status(400).send({ code: 'INVALID_DAY_OF_WEEK', message: 'dayOfWeek deve ser de 1 (seg) a 7 (dom).' });
      }

      const stored = await deps.storage.putObject({
        projectId: project.id,
        category: 'spreadsheets',
        productionId,
        filename: `${Date.now()}_${filename}`,
        body: buffer,
        contentType: isCsv
          ? 'text/csv'
          : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });

      const outcome = await withProjectContext(db, project.id, async (tx) => {
        const [production] = await tx
          .select()
          .from(productions)
          .where(eq(productions.id, productionId))
          .limit(1);
        if (!production) return null;

        const [mappingRow] = await tx
          .select()
          .from(projectSpreadsheetMappings)
          .where(eq(projectSpreadsheetMappings.projectId, project.id))
          .limit(1);
        const mapping: SpreadsheetMapping = mappingRow?.mappingJson ?? DEFAULT_SPREADSHEET_MAPPING;

        const workbook = isCsv
          ? parseCsvBuffer(buffer, mapping.sheetName)
          : await parseXlsxBuffer(buffer);

        const validationRes = validateParsedWorkbook({
          workbook,
          mapping,
          requireDateColumn: production.periodicity === 'WEEKLY' && explicitDayOfWeek === null,
          explicitDayOfWeek,
        });

        // Substitui a importação do mesmo dayOfWeek no modo WEEKLY ou as importações anteriores no modo MONTHLY
        if (production.periodicity === 'WEEKLY' && explicitDayOfWeek !== null) {
          await tx
            .delete(spreadsheetImports)
            .where(
              and(
                eq(spreadsheetImports.productionId, productionId),
                eq(spreadsheetImports.dayOfWeek, explicitDayOfWeek),
              ),
            );
        } else if (production.periodicity !== 'WEEKLY') {
          await tx
            .delete(spreadsheetImports)
            .where(eq(spreadsheetImports.productionId, productionId));
        }

        const [imp] = await tx
          .insert(spreadsheetImports)
          .values({
            projectId: project.id,
            productionId,
            sourceType: isCsv ? 'CSV' : 'XLSX',
            filenameOrUrl: filename,
            storageKey: stored.key,
            dayOfWeek: explicitDayOfWeek,
            validationStatus: validationRes.validationStatus,
            issuesJson: validationRes.issues,
            extractedRowsJson: validationRes.extractedRows,
            warningsAcknowledged: validationRes.validationStatus === 'VALID',
            importedBy: user.userId,
          })
          .returning();

        const rebuilt = await rebuildProductionSourcesAndAnalytics(tx, {
          projectId: project.id,
          projectName: project.name,
          productionId,
          actorUserId: user.userId,
          ai: deps.ai,
        });

        await recordHistory(tx, {
          projectId: project.id,
          productionId,
          actionType: 'SPREADSHEET_IMPORTED',
          summary: `Planilha "${filename}" importada (${validationRes.validationStatus})`,
          details: {
            importId: imp.id,
            sourceType: imp.sourceType,
            validationStatus: validationRes.validationStatus,
            issues: validationRes.issues,
          },
          actor: user,
          actorProjectRole: projectRole,
        });

        return {
          importRecord: imp,
          ...rebuilt,
        };
      });

      if (!outcome) {
        return reply.status(404).send({ code: 'PRODUCTION_NOT_FOUND', message: 'Produção não encontrada.' });
      }

      const status = outcome.importRecord.validationStatus === 'INVALID_BLOCKED' ? 422 : 201;
      return reply.status(status).send(outcome);
    },
  );

  // RF-D01c: Importar Google Sheets por link/conexão, estritamente restrito ao projeto
  app.post(
    '/api/projects/:projectId/productions/:productionId/import-google-sheet',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;
      const { productionId } = request.params as { productionId: string };

      // Validação de permissão para importação via Google Sheets
      if (!canEditProduction(user, projectRole)) {
        return reply.status(403).send({ code: 'FORBIDDEN_UPLOAD', message: 'Sem permissão para importar planilhas.' });
      }

      const parsed = ImportGoogleSheetSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ code: 'VALIDATION_ERROR', issues: parsed.error.issues });
      }

      const outcome = await withProjectContext(db, project.id, async (tx) => {
        const [production] = await tx
          .select()
          .from(productions)
          .where(eq(productions.id, productionId))
          .limit(1);
        if (!production) return { error: 'NOT_FOUND' as const };

        const connections = await tx
          .select()
          .from(projectSheetConnections)
          .where(eq(projectSheetConnections.projectId, project.id));

        let authorizedConn: (typeof connections)[number] | undefined;
        if (parsed.data.connectionId) {
          authorizedConn = connections.find((c) => c.id === parsed.data.connectionId);
        } else if (parsed.data.spreadsheetUrl) {
          const requestedId = extractGoogleSpreadsheetId(parsed.data.spreadsheetUrl);
          authorizedConn = connections.find((c) => c.spreadsheetId === requestedId);
        }

        // Trava de segurança (RF-D01c): permite importar apenas planilhas previamente autorizadas para este projeto
        if (!authorizedConn) {
          return { error: 'SHEET_NOT_AUTHORIZED' as const };
        }

        const [mappingRow] = await tx
          .select()
          .from(projectSpreadsheetMappings)
          .where(eq(projectSpreadsheetMappings.projectId, project.id))
          .limit(1);
        const mapping: SpreadsheetMapping = mappingRow?.mappingJson ?? DEFAULT_SPREADSHEET_MAPPING;

        const workbook = await deps.sheets.fetchSpreadsheet({
          spreadsheetId: authorizedConn.spreadsheetId,
          tabName: authorizedConn.tabName,
        });

        const validationRes = validateParsedWorkbook({
          workbook,
          mapping,
          requireDateColumn: production.periodicity === 'WEEKLY' && !parsed.data.dayOfWeek,
          explicitDayOfWeek: parsed.data.dayOfWeek ?? null,
        });

        if (production.periodicity !== 'WEEKLY') {
          await tx
            .delete(spreadsheetImports)
            .where(eq(spreadsheetImports.productionId, productionId));
        }

        const [imp] = await tx
          .insert(spreadsheetImports)
          .values({
            projectId: project.id,
            productionId,
            sourceType: 'GOOGLE_SHEETS',
            filenameOrUrl: authorizedConn.sheetUrl,
            storageKey: null,
            dayOfWeek: parsed.data.dayOfWeek ?? null,
            validationStatus: validationRes.validationStatus,
            issuesJson: validationRes.issues,
            extractedRowsJson: validationRes.extractedRows,
            warningsAcknowledged: validationRes.validationStatus === 'VALID',
            importedBy: user.userId,
          })
          .returning();

        const rebuilt = await rebuildProductionSourcesAndAnalytics(tx, {
          projectId: project.id,
          projectName: project.name,
          productionId,
          actorUserId: user.userId,
          ai: deps.ai,
        });

        await recordHistory(tx, {
          projectId: project.id,
          productionId,
          actionType: 'GOOGLE_SHEET_IMPORTED',
          summary: `Google Sheets "${authorizedConn.label}" importado (${validationRes.validationStatus})`,
          details: {
            importId: imp.id,
            spreadsheetId: authorizedConn.spreadsheetId,
            validationStatus: validationRes.validationStatus,
          },
          actor: user,
          actorProjectRole: projectRole,
        });

        return { importRecord: imp, ...rebuilt };
      });

      if ('error' in outcome) {
        if (outcome.error === 'NOT_FOUND') {
          return reply.status(404).send({ code: 'PRODUCTION_NOT_FOUND', message: 'Produção não encontrada.' });
        }
        return reply.status(403).send({
          code: 'SHEET_NOT_AUTHORIZED_FOR_PROJECT',
          message: 'Planilha do Google Sheets não autorizada para este projeto (RF-D01c).',
        });
      }

      const status = outcome.importRecord.validationStatus === 'INVALID_BLOCKED' ? 422 : 201;
      return reply.status(status).send(outcome);
    },
  );

  // RF-D01e: Analista confirma ciência dos avisos (ex.: valor calculado de fórmula)
  app.post(
    '/api/projects/:projectId/productions/:productionId/acknowledge-warnings',
    { preHandler: [requireAuth, requireProjectAccess] },
    async (request, reply) => {
      const user = request.authUser!;
      const { project, projectRole } = request.projectAccess!;
      const { productionId } = request.params as { productionId: string };

      // Validação de permissão para confirmação de avisos da planilha
      if (!canEditProduction(user, projectRole)) {
        return reply.status(403).send({ code: 'FORBIDDEN', message: 'Sem permissão.' });
      }

      const rebuilt = await withProjectContext(db, project.id, async (tx) => {
        await tx
          .update(spreadsheetImports)
          .set({ warningsAcknowledged: true })
          .where(eq(spreadsheetImports.productionId, productionId));

        const res = await rebuildProductionSourcesAndAnalytics(tx, {
          projectId: project.id,
          projectName: project.name,
          productionId,
          actorUserId: user.userId,
          ai: deps.ai,
        });

        await recordHistory(tx, {
          projectId: project.id,
          productionId,
          actionType: 'SPREADSHEET_WARNINGS_ACKNOWLEDGED',
          summary: 'Analista confirmou ciência dos avisos de importação da planilha (valores calculados)',
          details: {},
          actor: user,
          actorProjectRole: projectRole,
        });

        return res;
      });

      return reply.send(rebuilt);
    },
  );
}
