/**
 * Definição de DDL idempotente, políticas de Row-Level Security (RLS) e contexto transacional
 * por projeto na plataforma Lagos. Garante isolamento multi-tenant estrito no PostgreSQL
 * através da role `lagos_app` (NOBYPASSRLS) e da variável de sessão `app.current_project_id`.
 */
import { sql } from 'drizzle-orm';
import type { DatabaseClient } from './client.js';

/**
 * Lista de tabelas isoladas por `project_id` que recebem políticas RLS `tenant_isolation`.
 */
export const PROJECT_SCOPED_TABLES = [
  'project_configs',
  'productions',
  'source_documents',
  'extracted_indicators',
  'validation_runs',
  'production_sources',
  'production_analytics',
  'project_spreadsheet_mappings',
  'project_sheet_connections',
  'spreadsheet_imports',
  'script_versions',
  'render_jobs',
  'approvals',
  'export_records',
  'change_history',
  'cost_ledger_entries',
  'project_data_connectors',
  'production_schedules',
  'production_batches',
] as const;

/**
 * Script SQL idempotente que cria a role `lagos_app`, todas as tabelas e colunas evolutivas,
 * concede permissões e habilita/força Row-Level Security nas tabelas vinculadas a projeto.
 */
export const INIT_SCHEMA_AND_RLS_SQL = `
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lagos_app') THEN
    CREATE ROLE lagos_app NOLOGIN NOBYPASSRLS;
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  global_role TEXT NOT NULL DEFAULT 'USER',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS system_settings (
  id TEXT PRIMARY KEY,
  drive_export_folder_id TEXT NOT NULL,
  drive_export_folder_name TEXT NOT NULL,
  lagos_brand_json JSONB NOT NULL,
  updated_by UUID REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  client_name TEXT NOT NULL,
  category_label TEXT NOT NULL DEFAULT 'RELATÓRIOS EXECUTIVOS',
  description TEXT NOT NULL DEFAULT '',
  is_internal BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  client_drive_folder_id TEXT,
  drive_subfolder_name TEXT,
  resolved_drive_subfolder_id TEXT,
  pending_fields_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE projects ADD COLUMN IF NOT EXISTS client_drive_folder_id TEXT;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS drive_subfolder_name TEXT;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS resolved_drive_subfolder_id TEXT;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS pending_fields_json JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE TABLE IF NOT EXISTS project_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(project_id, user_id)
);

CREATE TABLE IF NOT EXISTS project_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL UNIQUE REFERENCES projects(id) ON DELETE CASCADE,
  brand_kit_json JSONB NOT NULL,
  enabled_periodicities JSONB NOT NULL,
  default_periodicity TEXT NOT NULL DEFAULT 'MONTHLY',
  allowed_styles JSONB NOT NULL,
  default_style TEXT NOT NULL DEFAULT 'INSTITUCIONAL',
  allowed_formats JSONB NOT NULL DEFAULT '["VIDEO"]'::jsonb,
  default_format TEXT NOT NULL DEFAULT 'VIDEO',
  default_aspect_ratio TEXT NOT NULL DEFAULT '16:9',
  voice_config_json JSONB NOT NULL,
  validation_rules_json JSONB NOT NULL,
  avatar_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  allow_internal_cartoon_avatar BOOLEAN NOT NULL DEFAULT FALSE,
  allow_heygen_realistic BOOLEAN NOT NULL DEFAULT FALSE,
  heygen_avatar_id TEXT,
  editing_mode TEXT NOT NULL DEFAULT 'PROMPT_ONLY',
  ric_mode_paused BOOLEAN NOT NULL DEFAULT TRUE,
  client_direct_login_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  incomplete_period_policy TEXT NOT NULL DEFAULT 'WARN_AND_CONFIRM',
  brand_kit_id UUID,
  template_id UUID,
  updated_by UUID REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE project_configs ADD COLUMN IF NOT EXISTS incomplete_period_policy TEXT NOT NULL DEFAULT 'WARN_AND_CONFIRM';
ALTER TABLE project_configs ADD COLUMN IF NOT EXISTS allowed_formats JSONB NOT NULL DEFAULT '["VIDEO"]'::jsonb;
ALTER TABLE project_configs ADD COLUMN IF NOT EXISTS default_format TEXT NOT NULL DEFAULT 'VIDEO';
ALTER TABLE project_configs ADD COLUMN IF NOT EXISTS avatar_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE project_configs ADD COLUMN IF NOT EXISTS allow_heygen_realistic BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE project_configs ADD COLUMN IF NOT EXISTS heygen_avatar_id TEXT;
ALTER TABLE project_configs ADD COLUMN IF NOT EXISTS editing_mode TEXT NOT NULL DEFAULT 'PROMPT_ONLY';
ALTER TABLE project_configs ADD COLUMN IF NOT EXISTS ric_mode_paused BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE project_configs ADD COLUMN IF NOT EXISTS client_direct_login_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE project_configs ADD COLUMN IF NOT EXISTS brand_kit_id UUID;
ALTER TABLE project_configs ADD COLUMN IF NOT EXISTS template_id UUID;

CREATE TABLE IF NOT EXISTS productions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  periodicity TEXT NOT NULL DEFAULT 'MONTHLY',
  output_format TEXT NOT NULL DEFAULT 'VIDEO',
  reference_period TEXT NOT NULL,
  period_start TEXT,
  period_end TEXT,
  selected_style TEXT NOT NULL DEFAULT 'INSTITUCIONAL',
  selected_voice_id TEXT NOT NULL,
  speech_rate DOUBLE PRECISION NOT NULL DEFAULT 1.0,
  avatar_mode TEXT NOT NULL DEFAULT 'NONE',
  status TEXT NOT NULL DEFAULT 'DRAFT_UPLOAD',
  completeness_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  completeness_justification TEXT,
  completeness_confirmed_by UUID REFERENCES users(id),
  current_script_version_id UUID,
  current_render_job_id UUID,
  series_group_id UUID,
  series_slot INTEGER,
  series_section_key TEXT,
  parent_base_production_id UUID,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE productions ADD COLUMN IF NOT EXISTS period_start TEXT;
ALTER TABLE productions ADD COLUMN IF NOT EXISTS period_end TEXT;
ALTER TABLE productions ADD COLUMN IF NOT EXISTS completeness_confirmed BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE productions ADD COLUMN IF NOT EXISTS completeness_justification TEXT;
ALTER TABLE productions ADD COLUMN IF NOT EXISTS completeness_confirmed_by UUID REFERENCES users(id);
ALTER TABLE productions ADD COLUMN IF NOT EXISTS output_format TEXT NOT NULL DEFAULT 'VIDEO';
ALTER TABLE productions ADD COLUMN IF NOT EXISTS series_group_id UUID;
ALTER TABLE productions ADD COLUMN IF NOT EXISTS series_slot INTEGER;
ALTER TABLE productions ADD COLUMN IF NOT EXISTS series_section_key TEXT;
ALTER TABLE productions ADD COLUMN IF NOT EXISTS parent_base_production_id UUID;
ALTER TABLE productions ADD COLUMN IF NOT EXISTS speech_rate DOUBLE PRECISION NOT NULL DEFAULT 1.0;

CREATE TABLE IF NOT EXISTS source_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  production_id UUID NOT NULL REFERENCES productions(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  file_size_bytes INTEGER NOT NULL,
  sha256_hash TEXT NOT NULL,
  page_count INTEGER NOT NULL,
  day_of_week INTEGER,
  document_date TEXT,
  extracted_pages_json JSONB NOT NULL,
  segments_json JSONB NOT NULL,
  uploaded_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE source_documents ADD COLUMN IF NOT EXISTS day_of_week INTEGER;
ALTER TABLE source_documents ADD COLUMN IF NOT EXISTS document_date TEXT;

CREATE TABLE IF NOT EXISTS extracted_indicators (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  production_id UUID NOT NULL REFERENCES productions(id) ON DELETE CASCADE,
  source_document_id UUID REFERENCES source_documents(id) ON DELETE CASCADE,
  spreadsheet_import_id UUID,
  source_kind TEXT NOT NULL DEFAULT 'PDF',
  source_sheet_name TEXT,
  source_row_number INTEGER,
  was_formula_calculated BOOLEAN NOT NULL DEFAULT FALSE,
  indicator_key TEXT NOT NULL,
  label TEXT NOT NULL,
  value_text TEXT NOT NULL,
  numeric_value DOUBLE PRECISION,
  unit TEXT,
  delta_text TEXT,
  category TEXT NOT NULL,
  source_page INTEGER NOT NULL,
  source_excerpt TEXT NOT NULL,
  sentiment_base TEXT,
  is_locked BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE extracted_indicators ALTER COLUMN source_document_id DROP NOT NULL;
ALTER TABLE extracted_indicators ADD COLUMN IF NOT EXISTS spreadsheet_import_id UUID;
ALTER TABLE extracted_indicators ADD COLUMN IF NOT EXISTS source_kind TEXT NOT NULL DEFAULT 'PDF';
ALTER TABLE extracted_indicators ADD COLUMN IF NOT EXISTS source_sheet_name TEXT;
ALTER TABLE extracted_indicators ADD COLUMN IF NOT EXISTS source_row_number INTEGER;
ALTER TABLE extracted_indicators ADD COLUMN IF NOT EXISTS was_formula_calculated BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE extracted_indicators ADD COLUMN IF NOT EXISTS sentiment_base TEXT;

CREATE TABLE IF NOT EXISTS validation_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  production_id UUID NOT NULL REFERENCES productions(id) ON DELETE CASCADE,
  overall_passed BOOLEAN NOT NULL,
  checks_json JSONB NOT NULL,
  validated_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS production_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  parent_production_id UUID NOT NULL REFERENCES productions(id) ON DELETE CASCADE,
  source_production_id UUID NOT NULL REFERENCES productions(id) ON DELETE CASCADE,
  month_slot INTEGER NOT NULL,
  month_label TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS production_analytics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  production_id UUID NOT NULL UNIQUE REFERENCES productions(id) ON DELETE CASCADE,
  previous_production_id UUID,
  completeness_json JSONB NOT NULL,
  consolidated_metrics_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  comparisons_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  trends_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  computed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS project_spreadsheet_mappings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL UNIQUE REFERENCES projects(id) ON DELETE CASCADE,
  mapping_json JSONB NOT NULL,
  updated_by UUID REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS project_sheet_connections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  spreadsheet_id TEXT NOT NULL,
  label TEXT NOT NULL,
  sheet_url TEXT NOT NULL,
  tab_name TEXT NOT NULL DEFAULT 'Indicadores',
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(project_id, spreadsheet_id)
);

CREATE TABLE IF NOT EXISTS spreadsheet_imports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  production_id UUID NOT NULL REFERENCES productions(id) ON DELETE CASCADE,
  source_type TEXT NOT NULL,
  filename_or_url TEXT NOT NULL,
  storage_key TEXT,
  day_of_week INTEGER,
  validation_status TEXT NOT NULL,
  issues_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  extracted_rows_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  warnings_acknowledged BOOLEAN NOT NULL DEFAULT FALSE,
  imported_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS script_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  production_id UUID NOT NULL REFERENCES productions(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  origin TEXT NOT NULL,
  prompt_text TEXT,
  change_summary TEXT NOT NULL,
  scenes_json JSONB NOT NULL,
  total_duration_sec INTEGER NOT NULL,
  approval_status TEXT NOT NULL DEFAULT 'PENDING',
  approved_by UUID REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS render_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  production_id UUID NOT NULL REFERENCES productions(id) ON DELETE CASCADE,
  script_version_id UUID NOT NULL REFERENCES script_versions(id) ON DELETE CASCADE,
  voice_id TEXT NOT NULL,
  visual_style TEXT NOT NULL,
  output_format TEXT NOT NULL DEFAULT 'VIDEO',
  aspect_ratio TEXT NOT NULL DEFAULT '16:9',
  render_version TEXT NOT NULL DEFAULT 'VERSION_A_PPT_VOICE',
  auto_ducking BOOLEAN NOT NULL DEFAULT TRUE,
  speech_rate DOUBLE PRECISION NOT NULL DEFAULT 1.0,
  avatar_mode TEXT NOT NULL DEFAULT 'NONE',
  avatar_placement TEXT NOT NULL DEFAULT 'INTRO_OUTRO_ONLY',
  light_presence_mode TEXT NOT NULL DEFAULT 'AUDIO_WAVE',
  heygen_avatar_id TEXT,
  status TEXT NOT NULL DEFAULT 'QUEUED',
  progress INTEGER NOT NULL DEFAULT 0,
  stage_message TEXT NOT NULL DEFAULT 'Aguardando na fila',
  audio_tracks_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  output_video_storage_key TEXT,
  output_artifact_manifest_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  duration_sec INTEGER,
  resolution TEXT NOT NULL DEFAULT '1920x1080',
  fps INTEGER NOT NULL DEFAULT 30,
  dual_branding_applied BOOLEAN NOT NULL DEFAULT TRUE,
  error_message TEXT,
  requested_by UUID NOT NULL REFERENCES users(id),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE render_jobs ADD COLUMN IF NOT EXISTS output_format TEXT NOT NULL DEFAULT 'VIDEO';
ALTER TABLE render_jobs ADD COLUMN IF NOT EXISTS aspect_ratio TEXT NOT NULL DEFAULT '16:9';
ALTER TABLE render_jobs ADD COLUMN IF NOT EXISTS render_version TEXT NOT NULL DEFAULT 'VERSION_A_PPT_VOICE';
ALTER TABLE render_jobs ADD COLUMN IF NOT EXISTS avatar_mode TEXT NOT NULL DEFAULT 'NONE';
ALTER TABLE render_jobs ADD COLUMN IF NOT EXISTS avatar_placement TEXT NOT NULL DEFAULT 'INTRO_OUTRO_ONLY';
ALTER TABLE render_jobs ADD COLUMN IF NOT EXISTS light_presence_mode TEXT NOT NULL DEFAULT 'AUDIO_WAVE';
ALTER TABLE render_jobs ADD COLUMN IF NOT EXISTS heygen_avatar_id TEXT;
ALTER TABLE render_jobs ADD COLUMN IF NOT EXISTS output_artifact_manifest_json JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE render_jobs ADD COLUMN IF NOT EXISTS speech_rate DOUBLE PRECISION NOT NULL DEFAULT 1.0;

CREATE TABLE IF NOT EXISTS approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  production_id UUID NOT NULL REFERENCES productions(id) ON DELETE CASCADE,
  stage TEXT NOT NULL,
  script_version_id UUID NOT NULL REFERENCES script_versions(id) ON DELETE CASCADE,
  render_job_id UUID REFERENCES render_jobs(id) ON DELETE CASCADE,
  decision TEXT NOT NULL,
  checklist_json JSONB NOT NULL,
  notes TEXT,
  decided_by UUID NOT NULL REFERENCES users(id),
  decided_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS export_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  production_id UUID NOT NULL REFERENCES productions(id) ON DELETE CASCADE,
  render_job_id UUID NOT NULL REFERENCES render_jobs(id) ON DELETE CASCADE,
  final_approval_id UUID NOT NULL REFERENCES approvals(id),
  exported_filename TEXT NOT NULL,
  output_format TEXT NOT NULL DEFAULT 'VIDEO',
  avatar_mode TEXT NOT NULL DEFAULT 'NONE',
  drive_folder_id TEXT NOT NULL,
  drive_file_id TEXT NOT NULL,
  drive_web_view_link TEXT NOT NULL,
  delivery_status TEXT NOT NULL DEFAULT 'IN_COMPANY_FOLDER',
  client_drive_folder_id TEXT,
  client_drive_file_id TEXT,
  client_share_link TEXT,
  delivered_by UUID REFERENCES users(id),
  delivered_at TIMESTAMPTZ,
  exported_by UUID NOT NULL REFERENCES users(id),
  exported_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE export_records ADD COLUMN IF NOT EXISTS output_format TEXT NOT NULL DEFAULT 'VIDEO';
ALTER TABLE export_records ADD COLUMN IF NOT EXISTS avatar_mode TEXT NOT NULL DEFAULT 'NONE';
ALTER TABLE export_records ADD COLUMN IF NOT EXISTS delivery_status TEXT NOT NULL DEFAULT 'IN_COMPANY_FOLDER';
ALTER TABLE export_records ADD COLUMN IF NOT EXISTS client_drive_folder_id TEXT;
ALTER TABLE export_records ADD COLUMN IF NOT EXISTS client_drive_file_id TEXT;
ALTER TABLE export_records ADD COLUMN IF NOT EXISTS client_share_link TEXT;
ALTER TABLE export_records ADD COLUMN IF NOT EXISTS delivered_by UUID REFERENCES users(id);
ALTER TABLE export_records ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS change_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  production_id UUID REFERENCES productions(id) ON DELETE CASCADE,
  action_type TEXT NOT NULL,
  summary TEXT NOT NULL,
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  actor_user_id UUID NOT NULL REFERENCES users(id),
  actor_name TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS brand_kit_library (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  scope_project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
  brand_kit_json JSONB NOT NULL,
  is_system_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS template_library (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  scope_project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
  visual_style TEXT NOT NULL DEFAULT 'INSTITUCIONAL',
  supported_formats_json JSONB NOT NULL DEFAULT '["VIDEO"]'::jsonb,
  default_scenes_count INTEGER NOT NULL DEFAULT 6,
  scene_structure_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_system_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS cost_ledger_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  production_id UUID REFERENCES productions(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  operation TEXT NOT NULL,
  units DOUBLE PRECISION NOT NULL DEFAULT 1,
  unit_type TEXT NOT NULL,
  estimated_cost_usd DOUBLE PRECISION NOT NULL DEFAULT 0,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS project_data_connectors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  connector_type TEXT NOT NULL DEFAULT 'REST_JSON',
  endpoint_url TEXT NOT NULL,
  auth_type TEXT NOT NULL DEFAULT 'NONE',
  auth_env_var TEXT,
  headers_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  auto_import_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  cron_expression TEXT,
  last_synced_at TIMESTAMPTZ,
  last_sync_status TEXT,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS production_schedules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  periodicity TEXT NOT NULL,
  output_format TEXT NOT NULL DEFAULT 'VIDEO',
  visual_style TEXT NOT NULL DEFAULT 'INSTITUCIONAL',
  cron_expression TEXT NOT NULL,
  connector_id UUID REFERENCES project_data_connectors(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  last_run_at TIMESTAMPTZ,
  next_run_at TIMESTAMPTZ,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS production_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING',
  total_items INTEGER NOT NULL DEFAULT 0,
  completed_items INTEGER NOT NULL DEFAULT 0,
  items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

GRANT USAGE ON SCHEMA public TO lagos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO lagos_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO lagos_app;

${PROJECT_SCOPED_TABLES.map(
  (tbl) => `
ALTER TABLE ${tbl} ENABLE ROW LEVEL SECURITY;
ALTER TABLE ${tbl} FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON ${tbl};
CREATE POLICY tenant_isolation ON ${tbl}
  AS PERMISSIVE
  FOR ALL
  TO lagos_app
  USING (project_id::text = current_setting('app.current_project_id', true))
  WITH CHECK (project_id::text = current_setting('app.current_project_id', true));
`,
).join('\n')}
`;

/**
 * Tipo da transação Drizzle passada ao callback de `withProjectContext`.
 */
export type DbTransaction = Parameters<Parameters<DatabaseClient['transaction']>[0]>[0];

/**
 * RNF-01: Executa operações dentro de uma transação com PostgreSQL RLS ativo
 * para a role `lagos_app` (NOBYPASSRLS) e `app.current_project_id = projectId`.
 */
export async function withProjectContext<T>(
  db: DatabaseClient,
  projectId: string,
  fn: (tx: DbTransaction) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    // Ativa a role sem privilégio de bypass para que as políticas RLS sejam aplicadas
    await tx.execute(sql`SET LOCAL ROLE lagos_app`);
    // Vincula o escopo da transação ao projeto autorizado na requisição
    await tx.execute(sql`SELECT set_config('app.current_project_id', ${projectId}, true)`);
    return fn(tx);
  });
}
