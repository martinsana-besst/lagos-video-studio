# Guia de Deploy no Google Cloud Run — Lagos Estúdio de Vídeos

A plataforma roda em **container único no Google Cloud Run** com `@lagos/web` (Next.js na porta `8080` fazendo proxy de `/api/*` para `@lagos/api` na porta `4001`), **Chromium + FFmpeg + Remotion** instalados nativamente para renderização real de vídeos MP4 (`16:9`, `9:16`, `1:1`), e suporte a **Cloud SQL (PostgreSQL 16)** + **Cloud Storage (S3 interop)**.

---

## 1. Deploy em 1 Comando (Modo Demonstração / Ponto de Uso)
Com a [Google Cloud CLI (`gcloud`)](https://cloud.google.com/sdk/docs/install) instalada e autenticada:

```powershell
gcloud auth login
gcloud config set project SEU_PROJECT_ID

gcloud run deploy lagos-video-studio `
  --source . `
  --region southamerica-east1 `
  --memory 4Gi `
  --cpu 2 `
  --timeout 900 `
  --allow-unauthenticated
```

> Ao subir sem `DATABASE_URL`, a API inicializa automaticamente o PGlite com RLS em `/tmp/lagos-pgdata` e popula os **8 usuários (5 perfis)**, os **6 contextos** (`FEBRABAN`, `Institucional Lagos`, `Governo de Sergipe`, `CNSEG`, `ROADIS`, `ÚNICO`) e o **pacote demo de 5 vídeos da FEBRABAN** (`AUTO_SEED_DEMO=true`).

---

## 2. Configurando para Produção Real no Google Cloud

### Banco de Dados (Cloud SQL PostgreSQL 16)
1. Crie uma instância **Cloud SQL for PostgreSQL 16** (ex.: `lagos-pg`) e o banco `lagos_studio`.
2. Conecte no Cloud Run com `--add-cloudsql-instances=PROJETO:REGIAO:lagos-pg` e defina:
   - `DATABASE_URL=postgresql://USUARIO:SENHA@localhost/lagos_studio?host=/cloudsql/PROJETO:REGIAO:lagos-pg`
   - As tabelas e políticas `FORCE ROW LEVEL SECURITY` de [rls.ts](file:///c:/TrabalhoLagos/Lagos_videos_studio/apps/api/src/db/rls.ts) são aplicadas automaticamente na inicialização.

### Armazenamento Persistente (Google Cloud Storage via S3 Interop)
Ative as chaves HMAC em **Cloud Storage → Settings → Interoperability** e configure:
- `S3_ENDPOINT=https://storage.googleapis.com`
- `S3_REGION=southamerica-east1`
- `S3_BUCKET=seu-bucket-lagos-studio`
- `S3_ACCESS_KEY_ID=...`
- `S3_SECRET_ACCESS_KEY=...`

### Segurança & Integrações (Cloud Run Env Vars / Secret Manager)
- `JWT_SECRET` (mínimo 32 caracteres aleatórios)
- `STORAGE_SIGNING_SECRET` (mínimo 32 caracteres aleatórios)
- `WEB_ORIGIN=https://SEU-SERVICO.a.run.app`
- `ANTHROPIC_API_KEY` (ou `OPENAI_API_KEY` / `GEMINI_API_KEY`)
- `ELEVENLABS_API_KEY`
- `HEYGEN_API_KEY`
- `GOOGLE_SERVICE_ACCOUNT_JSON` (para Google Drive e Google Sheets reais)
- `DEFAULT_DRIVE_EXPORT_FOLDER_ID=1rYFSFPt4XuXilEwFgnQ_Rj764SGfy0fe`

---

## 3. Deploy Contínuo via Cloud Build
O arquivo [cloudbuild.yaml](file:///c:/TrabalhoLagos/Lagos_videos_studio/cloudbuild.yaml) já está pronto para acionar builds automáticos a partir do repositório no GitHub via **Cloud Build Triggers**.
