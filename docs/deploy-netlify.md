# Guia Rápido de Publicação no Netlify & Arquitetura — Lagos Estúdio de Vídeos

## 1. Arquitetura para Netlify (Ponto de Uso)
- **Frontend (`@lagos/web`)**: Next.js 15 App Router servido via `@netlify/plugin-nextjs` (`publish = "apps/web/.next"`).
- **Backend API (`netlify/functions/api.ts`)**: Netlify Function v2 envolvendo o servidor Fastify (`@lagos/api`) e roteada via `netlify.toml` (`[[redirects]] /api/* -> /.netlify/functions/api/:splat`).
- **Banco & RLS**:
  - Em produção: configure `DATABASE_URL` apontando para PostgreSQL 16 (Neon, Supabase, RDS ou Elephant/Cloud SQL) com Row-Level Security (`FORCE ROW LEVEL SECURITY`) aplicado automaticamente na inicialização (`apps/api/src/db/rls.ts`).
  - Em modo demonstração/simulador (sem `DATABASE_URL`): usa PGlite em memória com RLS ativo e executa `runSeed()` + `seedDemoSeriesIfEmpty()` automaticamente no cold start.
- **Renderização (`RENDER_MODE`)**:
  - `RENDER_MODE=simulator` (padrão no `netlify.toml`): gera MP4 simulado válido com co-branding Cliente + Lagos e dimensões exatas (`16:9`, `9:16`, `1:1`) sem exigir Chromium/FFmpeg no runtime serverless.
  - `RENDER_MODE=remotion` (em servidor próprio/Docker/worker dedicado): executa renderização completa Remotion + FFmpeg em 1920×1080 / 1080×1920 / 1080×1080.

---

## 2. Schema do Banco de Dados (PostgreSQL + RLS)
As tabelas protegidas por `tenant_isolation` (`project_id::text = current_setting('app.current_project_id', true)`) são:
- `project_configs`: `brand_kit_json`, `enabled_periodicities`, `allowed_styles`, `allowed_formats`, `default_aspect_ratio`, `voice_config_json`, `validation_rules_json`, `avatar_enabled`, `allow_internal_cartoon_avatar`, `allow_heygen_realistic`, `editing_mode` (`PROMPT_ONLY` | `MANUAL_RIC`), `ric_mode_paused`, `client_direct_login_enabled`.
- `productions`: produções individuais e pacotes modulares (`series_group_id`, `series_slot`, `series_section_key`, `parent_base_production_id`).
- `source_documents`, `spreadsheet_imports`, `extracted_indicators` (`sentiment_base`, `is_locked`), `validation_runs`, `production_sources`, `production_analytics`.
- `script_versions`, `render_jobs` (`aspect_ratio`, `render_version`, `avatar_placement`, `light_presence_mode`), `approvals`, `export_records`, `change_history`.
- `brand_kit_library`, `template_library`, `cost_ledger_entries`, `project_data_connectors`, `production_schedules`, `production_batches`.

---

## 3. Passo a Passo para Publicar no Netlify
1. **Conectar o repositório** no painel do Netlify (ou usar Netlify CLI: `npx netlify deploy --build`).
2. **Configurar variáveis de ambiente** no Netlify (*Site configuration → Environment variables*):
   - Obrigatórias em produção: `JWT_SECRET`, `STORAGE_SIGNING_SECRET`, `DATABASE_URL` (PostgreSQL 16).
   - Storage S3 (recomendado para persistência fora do `/tmp`): `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`.
   - Integrações opcionais (se omitidas, operam em modo fallback/simulador): `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `ELEVENLABS_API_KEY`, `HEYGEN_API_KEY`, `GOOGLE_SERVICE_ACCOUNT_JSON`, `DEFAULT_DRIVE_EXPORT_FOLDER_ID`.
3. **Executar o build & deploy**:
   - O `netlify.toml` já define `command = "npm run build"`, `publish = "apps/web/.next"`, `functions = "netlify/functions"` e o plugin `@netlify/plugin-nextjs`.
4. **Testar imediatamente após publicar**:
   - Acesse `/login` e utilize um dos 5 perfis do seed (ex.: `admin@lagos.studio`, `gestao@lagos.studio`, `mariana.analista@lagos.studio`, `roberto.aprovador@lagos.studio` ou `cliente.febraban@lagos.studio`, senha padrão `Senha@123`).
