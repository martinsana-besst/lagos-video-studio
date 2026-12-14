# Arquitetura — Plataforma de Geração de Vídeos Lagos

## 1. Visão Geral
- **Monorepo `npm workspaces`**:
  - `@lagos/shared`: schemas Zod, matriz de permissões RBAC e guards de regras de negócio (`assertDualBranding`, `assertAvatarAllowedForProject`, `assertExportAllowed`).
  - `@lagos/video-engine`: composições Remotion (`1920x1080`, `30fps`) compartilhadas entre o `<Player />` do Next.js e o worker `@remotion/renderer`, incluindo a cena `TrendsComparisonScene`.
  - `@lagos/api`: Fastify + Drizzle ORM + PostgreSQL (PGlite local ou PostgreSQL externo via `DATABASE_URL`) + `exceljs` + `unpdf` + `pdf-lib` + `ffmpeg-static`.
  - `@lagos/web`: Next.js App Router.

## 2. Isolamento Multi-Projeto (`RNF-01`)
1. **PostgreSQL Row-Level Security (RLS)**: todas as 19 tabelas de projeto (`project_configs`, `productions`, `source_documents`, `extracted_indicators`, `validation_runs`, `production_sources`, `production_analytics`, `project_spreadsheet_mappings`, `project_sheet_connections`, `spreadsheet_imports`, `script_versions`, `render_jobs`, `approvals`, `export_records`, `change_history`, `cost_ledger_entries`, `project_data_connectors`, `production_schedules`, `production_batches`) possuem `project_id UUID NOT NULL` e política `tenant_isolation` aplicada à role `lagos_app` (`NOBYPASSRLS`) via `withProjectContext(db, projectId, tx)`.
2. **Middleware de API**: `requireProjectAccess` valida `project_memberships` antes de abrir a transação RLS.
3. **Google Sheets, Conectores, Drive & S3**: conexões Google Sheets e conectores de API são isolados por projeto (armazenando apenas nomes de variáveis de ambiente para segredos), objetos S3 ficam em `projects/{projectId}/...` e a entrega ao cliente (`RF-E06`) move arquivos da pasta única para a pasta do cliente com bloqueio explícito para avatar cartoon (`RF-P06a`).

## 3. Como Rodar Localmente e Executar os Testes
```powershell
npm install
npm run build
npm run seed
npm run dev:api   # API Fastify em http://127.0.0.1:4001
npm run dev:web   # Next.js em http://localhost:3000 (proxy /api -> http://127.0.0.1:4001)
```
Para executar todas as 8 suítes de testes (isolamento, bloqueio de exportação, E2E mensal com render real, semanal 7 dias + Sergipe, trimestral + tendências, planilhas + Google Sheets, onboarding zero-code + multi-formato + entrega e avatar/custos/conectores/lote/diff):
```powershell
npx --workspace=@lagos/api vitest run
```
