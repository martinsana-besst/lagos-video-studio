/**
 * Definição do schema relacional do PostgreSQL via Drizzle ORM para a plataforma Lagos.
 * Declara tabelas globais (usuários, configurações do sistema, projetos e vínculos)
 * e todas as tabelas escopadas por `project_id` protegidas por Row-Level Security (RLS).
 */
import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type {
  BrandKit,
  ScriptScene,
  SpreadsheetMapping,
  ValidationRuleConfig,
  VoiceConfig,
} from '@lagos/shared';

/**
 * Usuários cadastrados na plataforma Lagos e seus papéis globais.
 */
export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  globalRole: text('global_role').notNull().default('USER'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Configurações globais do sistema (pasta raiz oficial no Google Drive e marca Lagos).
 */
export const systemSettings = pgTable('system_settings', {
  id: text('id').primaryKey(),
  driveExportFolderId: text('drive_export_folder_id').notNull(),
  driveExportFolderName: text('drive_export_folder_name').notNull(),
  lagosBrandJson: jsonb('lagos_brand_json').$type<Record<string, unknown>>().notNull(),
  updatedBy: uuid('updated_by').references(() => users.id),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Projetos (clientes ou iniciativas internas) gerenciados no estúdio Lagos.
 */
export const projects = pgTable('projects', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  clientName: text('client_name').notNull(),
  categoryLabel: text('category_label').notNull().default('RELATÓRIOS EXECUTIVOS'),
  description: text('description').notNull().default(''),
  isInternal: boolean('is_internal').notNull().default(false),
  status: text('status').notNull().default('ACTIVE'),
  clientDriveFolderId: text('client_drive_folder_id'),
  driveSubfolderName: text('drive_subfolder_name'),
  resolvedDriveSubfolderId: text('resolved_drive_subfolder_id'),
  pendingFieldsJson: jsonb('pending_fields_json').$type<string[]>().notNull().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Vínculo N:N entre usuários e projetos definindo o papel RBAC em cada contexto.
 */
export const projectMemberships = pgTable(
  'project_memberships',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('project_memberships_proj_user_idx').on(table.projectId, table.userId)],
);

// --- TABELAS ESCOPADAS POR PROJETO (PROTEGIDAS POR ROW-LEVEL SECURITY DO POSTGRESQL) ---

/**
 * Configurações editoriais, visuais, de voz, avatar e validação específicas de cada projeto.
 */
export const projectConfigs = pgTable('project_configs', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id')
    .notNull()
    .unique()
    .references(() => projects.id, { onDelete: 'cascade' }),
  brandKitJson: jsonb('brand_kit_json').$type<BrandKit>().notNull(),
  enabledPeriodicities: jsonb('enabled_periodicities').$type<string[]>().notNull(),
  defaultPeriodicity: text('default_periodicity').notNull().default('MONTHLY'),
  allowedStyles: jsonb('allowed_styles').$type<string[]>().notNull(),
  defaultStyle: text('default_style').notNull().default('INSTITUCIONAL'),
  allowedFormats: jsonb('allowed_formats').$type<string[]>().notNull().default(['VIDEO']),
  defaultFormat: text('default_format').notNull().default('VIDEO'),
  defaultAspectRatio: text('default_aspect_ratio').notNull().default('16:9'),
  voiceConfigJson: jsonb('voice_config_json').$type<VoiceConfig>().notNull(),
  validationRulesJson: jsonb('validation_rules_json').$type<ValidationRuleConfig[]>().notNull(),
  avatarEnabled: boolean('avatar_enabled').notNull().default(false),
  allowInternalCartoonAvatar: boolean('allow_internal_cartoon_avatar').notNull().default(false),
  allowHeygenRealistic: boolean('allow_heygen_realistic').notNull().default(false),
  heygenAvatarId: text('heygen_avatar_id'),
  editingMode: text('editing_mode').notNull().default('PROMPT_ONLY'),
  ricModePaused: boolean('ric_mode_paused').notNull().default(true),
  clientDirectLoginEnabled: boolean('client_direct_login_enabled').notNull().default(false),
  incompletePeriodPolicy: text('incomplete_period_policy').notNull().default('WARN_AND_CONFIRM'),
  brandKitId: uuid('brand_kit_id'),
  templateId: uuid('template_id'),
  updatedBy: uuid('updated_by').references(() => users.id),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Produções audiovisuais/editoriais (mensais, semanais, trimestrais ou avulsas) de um projeto.
 */
export const productions = pgTable('productions', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  periodicity: text('periodicity').notNull().default('MONTHLY'),
  outputFormat: text('output_format').notNull().default('VIDEO'),
  referencePeriod: text('reference_period').notNull(),
  periodStart: text('period_start'),
  periodEnd: text('period_end'),
  selectedStyle: text('selected_style').notNull().default('INSTITUCIONAL'),
  selectedVoiceId: text('selected_voice_id').notNull(),
  speechRate: doublePrecision('speech_rate').notNull().default(1.0),
  avatarMode: text('avatar_mode').notNull().default('NONE'),
  status: text('status').notNull().default('DRAFT_UPLOAD'),
  completenessConfirmed: boolean('completeness_confirmed').notNull().default(false),
  completenessJustification: text('completeness_justification'),
  completenessConfirmedBy: uuid('completeness_confirmed_by').references(() => users.id),
  currentScriptVersionId: uuid('current_script_version_id'),
  currentRenderJobId: uuid('current_render_job_id'),
  seriesGroupId: uuid('series_group_id'),
  seriesSlot: integer('series_slot'),
  seriesSectionKey: text('series_section_key'),
  parentBaseProductionId: uuid('parent_base_production_id'),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Documentos PDF de origem enviados para uma produção, com páginas e segmentos extraídos.
 */
export const sourceDocuments = pgTable('source_documents', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  productionId: uuid('production_id')
    .notNull()
    .references(() => productions.id, { onDelete: 'cascade' }),
  filename: text('filename').notNull(),
  storageKey: text('storage_key').notNull(),
  fileSizeBytes: integer('file_size_bytes').notNull(),
  sha256Hash: text('sha256_hash').notNull(),
  pageCount: integer('page_count').notNull(),
  dayOfWeek: integer('day_of_week'),
  documentDate: text('document_date'),
  extractedPagesJson: jsonb('extracted_pages_json')
    .$type<Array<{ pageNumber: number; text: string }>>()
    .notNull(),
  segmentsJson: jsonb('segments_json')
    .$type<
      Array<{
        id: string;
        sectionTitle: string;
        summary: string;
        pageRange: string;
        highlights: string[];
      }>
    >()
    .notNull(),
  uploadedBy: uuid('uploaded_by')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Indicadores quantitativos e qualitativos extraídos e travados na fonte (PDF ou planilha).
 */
export const extractedIndicators = pgTable('extracted_indicators', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  productionId: uuid('production_id')
    .notNull()
    .references(() => productions.id, { onDelete: 'cascade' }),
  sourceDocumentId: uuid('source_document_id').references(() => sourceDocuments.id, {
    onDelete: 'cascade',
  }),
  spreadsheetImportId: uuid('spreadsheet_import_id'),
  sourceKind: text('source_kind').notNull().default('PDF'),
  sourceSheetName: text('source_sheet_name'),
  sourceRowNumber: integer('source_row_number'),
  wasFormulaCalculated: boolean('was_formula_calculated').notNull().default(false),
  indicatorKey: text('indicator_key').notNull(),
  label: text('label').notNull(),
  valueText: text('value_text').notNull(),
  numericValue: doublePrecision('numeric_value'),
  unit: text('unit'),
  deltaText: text('delta_text'),
  category: text('category').notNull(),
  sourcePage: integer('source_page').notNull(),
  sourceExcerpt: text('source_excerpt').notNull(),
  sentimentBase: text('sentiment_base'),
  isLocked: boolean('is_locked').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Histórico de execuções das regras de validação de dados e consistência da produção.
 */
export const validationRuns = pgTable('validation_runs', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  productionId: uuid('production_id')
    .notNull()
    .references(() => productions.id, { onDelete: 'cascade' }),
  overallPassed: boolean('overall_passed').notNull(),
  checksJson: jsonb('checks_json')
    .$type<
      Array<{
        ruleCode: string;
        label: string;
        status: 'PASSED' | 'WARNING' | 'FAILED';
        detail: string;
      }>
    >()
    .notNull(),
  validatedBy: uuid('validated_by')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Associação de produções mensais de origem usadas para consolidação de relatórios trimestrais.
 */
export const productionSources = pgTable('production_sources', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  parentProductionId: uuid('parent_production_id')
    .notNull()
    .references(() => productions.id, { onDelete: 'cascade' }),
  sourceProductionId: uuid('source_production_id')
    .notNull()
    .references(() => productions.id, { onDelete: 'cascade' }),
  monthSlot: integer('month_slot').notNull(),
  monthLabel: text('month_label').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Métricas analíticas consolidadas, completude temporal, comparativos e tendências da produção.
 */
export const productionAnalytics = pgTable('production_analytics', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  productionId: uuid('production_id')
    .notNull()
    .unique()
    .references(() => productions.id, { onDelete: 'cascade' }),
  previousProductionId: uuid('previous_production_id'),
  completenessJson: jsonb('completeness_json')
    .$type<{
      isComplete: boolean;
      expectedCount: number;
      presentCount: number;
      presentLabels: string[];
      missingLabels: string[];
      missingDays: number[];
      missingMonthSlots: number[];
    }>()
    .notNull(),
  consolidatedMetricsJson: jsonb('consolidated_metrics_json')
    .$type<Record<string, unknown>>()
    .notNull()
    .default({}),
  comparisonsJson: jsonb('comparisons_json')
    .$type<
      Array<{
        indicatorKey: string;
        label: string;
        currentValue: string;
        previousValue: string;
        deltaPct: string;
        numericDeltaPct: number;
      }>
    >()
    .notNull()
    .default([]),
  trendsJson: jsonb('trends_json')
    .$type<
      Array<{
        metric: string;
        direction: 'UPWARD' | 'DOWNWARD' | 'STABLE' | 'VOLATILE';
        insight: string;
        points: Array<{ label: string; value: number }>;
      }>
    >()
    .notNull()
    .default([]),
  computedAt: timestamp('computed_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Mapeamento de colunas e política de fórmulas para ingestão de planilhas do projeto.
 */
export const projectSpreadsheetMappings = pgTable('project_spreadsheet_mappings', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id')
    .notNull()
    .unique()
    .references(() => projects.id, { onDelete: 'cascade' }),
  mappingJson: jsonb('mapping_json').$type<SpreadsheetMapping>().notNull(),
  updatedBy: uuid('updated_by').references(() => users.id),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Conexões cadastradas com planilhas do Google Sheets vinculadas ao projeto.
 */
export const projectSheetConnections = pgTable(
  'project_sheet_connections',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    spreadsheetId: text('spreadsheet_id').notNull(),
    label: text('label').notNull(),
    sheetUrl: text('sheet_url').notNull(),
    tabName: text('tab_name').notNull().default('Indicadores'),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('project_sheet_conn_proj_sheet_idx').on(table.projectId, table.spreadsheetId),
  ],
);

/**
 * Registro de importações de planilhas (XLSX/CSV/Google Sheets), problemas e linhas extraídas.
 */
export const spreadsheetImports = pgTable('spreadsheet_imports', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  productionId: uuid('production_id')
    .notNull()
    .references(() => productions.id, { onDelete: 'cascade' }),
  sourceType: text('source_type').notNull(),
  filenameOrUrl: text('filename_or_url').notNull(),
  storageKey: text('storage_key'),
  dayOfWeek: integer('day_of_week'),
  validationStatus: text('validation_status').notNull(),
  issuesJson: jsonb('issues_json')
    .$type<
      Array<{
        severity: 'ERROR' | 'WARNING';
        code: string;
        sheetName: string;
        rowNumber?: number;
        columnName?: string;
        message: string;
      }>
    >()
    .notNull()
    .default([]),
  extractedRowsJson: jsonb('extracted_rows_json')
    .$type<
      Array<{
        indicator: string;
        valueText: string;
        numericValue: number | null;
        deltaText: string | null;
        category: string;
        period: string;
        dateText: string | null;
        dayOfWeek: number | null;
        sheetName: string;
        rowNumber: number;
        wasFormulaCalculated: boolean;
      }>
    >()
    .notNull()
    .default([]),
  warningsAcknowledged: boolean('warnings_acknowledged').notNull().default(false),
  importedBy: uuid('imported_by')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Versões de roteiro geradas por IA ou editadas manualmente para uma produção.
 */
export const scriptVersions = pgTable('script_versions', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  productionId: uuid('production_id')
    .notNull()
    .references(() => productions.id, { onDelete: 'cascade' }),
  versionNumber: integer('version_number').notNull(),
  origin: text('origin').notNull(),
  promptText: text('prompt_text'),
  changeSummary: text('change_summary').notNull(),
  scenesJson: jsonb('scenes_json').$type<ScriptScene[]>().notNull(),
  totalDurationSec: integer('total_duration_sec').notNull(),
  approvalStatus: text('approval_status').notNull().default('PENDING'),
  approvedBy: uuid('approved_by').references(() => users.id),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Fila e histórico de jobs de renderização (áudio TTS, Remotion/FFmpeg e artefatos).
 */
export const renderJobs = pgTable('render_jobs', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  productionId: uuid('production_id')
    .notNull()
    .references(() => productions.id, { onDelete: 'cascade' }),
  scriptVersionId: uuid('script_version_id')
    .notNull()
    .references(() => scriptVersions.id, { onDelete: 'cascade' }),
  voiceId: text('voice_id').notNull(),
  visualStyle: text('visual_style').notNull(),
  outputFormat: text('output_format').notNull().default('VIDEO'),
  aspectRatio: text('aspect_ratio').notNull().default('16:9'),
  renderVersion: text('render_version').notNull().default('VERSION_A_PPT_VOICE'),
  autoDucking: boolean('auto_ducking').notNull().default(true),
  speechRate: doublePrecision('speech_rate').notNull().default(1.0),
  avatarMode: text('avatar_mode').notNull().default('NONE'),
  avatarPlacement: text('avatar_placement').notNull().default('INTRO_OUTRO_ONLY'),
  lightPresenceMode: text('light_presence_mode').notNull().default('AUDIO_WAVE'),
  heygenAvatarId: text('heygen_avatar_id'),
  status: text('status').notNull().default('QUEUED'),
  progress: integer('progress').notNull().default(0),
  stageMessage: text('stage_message').notNull().default('Aguardando na fila'),
  audioTracksJson: jsonb('audio_tracks_json')
    .$type<
      Array<{
        sceneNumber: number;
        storageKey: string;
        durationSec: number;
        sceneDurationSec?: number;
        durationInFrames?: number;
        providerName?: string;
        speechRate?: number;
        wordTimestamps: Array<{ word: string; startSec: number; endSec: number }>;
      }>
    >()
    .notNull()
    .default([]),
  outputVideoStorageKey: text('output_video_storage_key'),
  outputArtifactManifestJson: jsonb('output_artifact_manifest_json')
    .$type<Record<string, unknown>>()
    .notNull()
    .default({}),
  durationSec: integer('duration_sec'),
  resolution: text('resolution').notNull().default('1920x1080'),
  fps: integer('fps').notNull().default(30),
  dualBrandingApplied: boolean('dual_branding_applied').notNull().default(true),
  errorMessage: text('error_message'),
  requestedBy: uuid('requested_by')
    .notNull()
    .references(() => users.id),
  startedAt: timestamp('started_at', { withTimezone: true }),
  completedAt: timestamp('completed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Registros formais de aprovação ou solicitação de ajustes em roteiro e renderização final.
 */
export const approvals = pgTable('approvals', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  productionId: uuid('production_id')
    .notNull()
    .references(() => productions.id, { onDelete: 'cascade' }),
  stage: text('stage').notNull(),
  scriptVersionId: uuid('script_version_id')
    .notNull()
    .references(() => scriptVersions.id, { onDelete: 'cascade' }),
  renderJobId: uuid('render_job_id').references(() => renderJobs.id, { onDelete: 'cascade' }),
  decision: text('decision').notNull(),
  checklistJson: jsonb('checklist_json').$type<Record<string, boolean>>().notNull(),
  notes: text('notes'),
  decidedBy: uuid('decided_by')
    .notNull()
    .references(() => users.id),
  decidedAt: timestamp('decided_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Histórico de exportações e entregas externas no Google Drive (pasta da empresa e do cliente).
 */
export const exportRecords = pgTable('export_records', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  productionId: uuid('production_id')
    .notNull()
    .references(() => productions.id, { onDelete: 'cascade' }),
  renderJobId: uuid('render_job_id')
    .notNull()
    .references(() => renderJobs.id, { onDelete: 'cascade' }),
  finalApprovalId: uuid('final_approval_id')
    .notNull()
    .references(() => approvals.id),
  exportedFilename: text('exported_filename').notNull(),
  outputFormat: text('output_format').notNull().default('VIDEO'),
  avatarMode: text('avatar_mode').notNull().default('NONE'),
  driveFolderId: text('drive_folder_id').notNull(),
  driveFileId: text('drive_file_id').notNull(),
  driveWebViewLink: text('drive_web_view_link').notNull(),
  deliveryStatus: text('delivery_status').notNull().default('IN_COMPANY_FOLDER'),
  clientDriveFolderId: text('client_drive_folder_id'),
  clientDriveFileId: text('client_drive_file_id'),
  clientShareLink: text('client_share_link'),
  deliveredBy: uuid('delivered_by').references(() => users.id),
  deliveredAt: timestamp('delivered_at', { withTimezone: true }),
  exportedBy: uuid('exported_by')
    .notNull()
    .references(() => users.id),
  exportedAt: timestamp('exported_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Trilha de auditoria de alterações realizadas em projetos e produções.
 */
export const changeHistory = pgTable('change_history', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  productionId: uuid('production_id').references(() => productions.id, { onDelete: 'cascade' }),
  actionType: text('action_type').notNull(),
  summary: text('summary').notNull(),
  detailsJson: jsonb('details_json').$type<Record<string, unknown>>().notNull().default({}),
  actorUserId: uuid('actor_user_id')
    .notNull()
    .references(() => users.id),
  actorName: text('actor_name').notNull(),
  actorRole: text('actor_role').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// --- ETAPAS 4 E 5: BIBLIOTECAS, RAZÃO DE CUSTOS, CONECTORES, AGENDAMENTOS E LOTES ---

/**
 * Biblioteca reutilizável de kits de marca (Brand Kits) globais ou por projeto.
 */
export const brandKitLibrary = pgTable('brand_kit_library', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  scopeProjectId: uuid('scope_project_id').references(() => projects.id, { onDelete: 'cascade' }),
  brandKitJson: jsonb('brand_kit_json').$type<BrandKit>().notNull(),
  isSystemDefault: boolean('is_system_default').notNull().default(false),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Biblioteca reutilizável de templates estruturais de cenas por estilo e formato.
 */
export const templateLibrary = pgTable('template_library', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  scopeProjectId: uuid('scope_project_id').references(() => projects.id, { onDelete: 'cascade' }),
  visualStyle: text('visual_style').notNull().default('INSTITUCIONAL'),
  supportedFormatsJson: jsonb('supported_formats_json').$type<string[]>().notNull().default(['VIDEO']),
  defaultScenesCount: integer('default_scenes_count').notNull().default(6),
  sceneStructureJson: jsonb('scene_structure_json')
    .$type<Array<Record<string, unknown>>>()
    .notNull()
    .default([]),
  isSystemDefault: boolean('is_system_default').notNull().default(false),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Razão de custos estimados por operação e provedor externo (IA, TTS, HeyGen, Render).
 */
export const costLedgerEntries = pgTable('cost_ledger_entries', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  productionId: uuid('production_id').references(() => productions.id, { onDelete: 'cascade' }),
  provider: text('provider').notNull(),
  operation: text('operation').notNull(),
  units: doublePrecision('units').notNull().default(1),
  unitType: text('unit_type').notNull(),
  estimatedCostUsd: doublePrecision('estimated_cost_usd').notNull().default(0),
  metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().notNull().default({}),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Conectores de dados externos (REST/JSON) configurados para sincronização automática no projeto.
 */
export const projectDataConnectors = pgTable('project_data_connectors', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  connectorType: text('connector_type').notNull().default('REST_JSON'),
  endpointUrl: text('endpoint_url').notNull(),
  authType: text('auth_type').notNull().default('NONE'),
  authEnvVar: text('auth_env_var'),
  headersJson: jsonb('headers_json').$type<Record<string, string>>().notNull().default({}),
  autoImportEnabled: boolean('auto_import_enabled').notNull().default(false),
  cronExpression: text('cron_expression'),
  lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
  lastSyncStatus: text('last_sync_status'),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Agendamentos recorrentes (cron) para criação e execução automatizada de produções.
 */
export const productionSchedules = pgTable('production_schedules', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  periodicity: text('periodicity').notNull(),
  outputFormat: text('output_format').notNull().default('VIDEO'),
  visualStyle: text('visual_style').notNull().default('INSTITUCIONAL'),
  cronExpression: text('cron_expression').notNull(),
  connectorId: uuid('connector_id').references(() => projectDataConnectors.id, {
    onDelete: 'set null',
  }),
  status: text('status').notNull().default('ACTIVE'),
  lastRunAt: timestamp('last_run_at', { withTimezone: true }),
  nextRunAt: timestamp('next_run_at', { withTimezone: true }),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Lotes de geração em massa de produções e acompanhamento do progresso por item.
 */
export const productionBatches = pgTable('production_batches', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  status: text('status').notNull().default('PENDING'),
  totalItems: integer('total_items').notNull().default(0),
  completedItems: integer('completed_items').notNull().default(0),
  itemsJson: jsonb('items_json')
    .$type<
      Array<{
        title: string;
        periodicity: string;
        outputFormat: string;
        referencePeriod: string;
        productionId?: string;
        status: string;
        error?: string;
      }>
    >()
    .notNull()
    .default([]),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
