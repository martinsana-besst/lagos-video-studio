# Estúdio de Vídeos Automatizados – Lagos Data Intelligence

Plataforma multi-cliente (*multi-tenant*) desenvolvida para automatizar a ingestão de dados, validação analítica, roteirização assistida por IA, narração neural em Português (PT-BR) com controle de velocidade e renderização de vídeos e peças multi-formato no padrão visual oficial da **Lagos Data Intelligence**.

---

## 1. Arquitetura e Stack Tecnológica

| Camada | Tecnologia | Função na plataforma |
| :--- | :--- | :--- |
| **Interface Web (`@lagos/web`)** | Next.js 15 (App Router), React, TypeScript, Tailwind CSS | Painel institucional com **Modo Claro/Escuro**, idioma **PT \| EN**, estúdio de roteiro em 4 passos, player ao vivo com Remotion Player e revisão sincronizada. |
| **Backend API (`@lagos/api`)** | Fastify, TypeScript, JWT/Cookies, Vitest | API REST modular com controle de acesso por papel, ingestão de PDFs (`unpdf`), planilhas `.xlsx`/`.csv` (`exceljs`), fila de renderização e trilha de auditoria. |
| **Banco de Dados & Isolamento** | PostgreSQL 16 + **Drizzle ORM** (**Row-Level Security / RLS**) + **PGlite** | Isolamento estrito por cliente diretamente no banco (`FORCE ROW LEVEL SECURITY`). Em desenvolvimento local e demonstrações, opera via PGlite embarcado sem dependências externas ou conectado ao PostgreSQL via `DATABASE_URL`. |
| **Motor de Vídeo (`@lagos/video-engine`)** | Remotion 4, Chromium, FFmpeg | Composições animadas (radar Lagos, contadores numéricos, barras temporais, cards diários, sentimento, riscos vs. oportunidades) em `16:9`, `9:16` e `1:1` + legendas `.vtt`/`.srt` + fallback simulador serverless. |
| **Narração & Ritmo (`TtsProvider`)** | **ElevenLabs** (`eleven_multilingual_v2`), **Edge Neural PT-BR** (`msedge-tts`), FFmpeg `atempo` | Vozes naturais em PT-BR com controle de velocidade (`0.75x` a `1.50x` global e por cena), preservação de pitch e cálculo automático da duração de cada cena (`áudio + 0.4s`). |
| **IA & Apresentadores** | **Google Gemini**, OpenAI, Anthropic, **HeyGen** | Extração, validação, sugestões inteligentes de prompts, edição por prompt preservando indicadores numéricos travados na fonte e suporte opcional a apresentador HeyGen. |
| **Infraestrutura & Saída** | **Google Cloud Run**, Cloud Build, Docker, Cloud Storage (S3 Interop), **Google Drive API**, Netlify | Deploy em container único (`Dockerfile` + `cloudbuild.yaml`) e exportação automatizada diretamente para subpastas dedicadas no Google Drive. |

---

## 2. Estrutura de Pastas do Monorepo

```text
lagos-video-studio/
├── apps/
│   ├── api/                        # Servidor Fastify, fila de renderização, providers e testes
│   │   ├── src/
│   │   │   ├── db/                 # Drizzle schema, policies PostgreSQL RLS e seed oficial
│   │   │   ├── middleware/         # Autenticação JWT/cookie e verificação de acesso por cliente
│   │   │   ├── providers/          # Adapters IA, TTS (ElevenLabs/Edge), HeyGen, PDF, Planilhas, S3, Drive
│   │   │   ├── routes/             # Rotas de auth, projetos, produções, roteiros, estúdio, custos e exportação
│   │   │   └── services/           # Fila assíncrona, validação, analytics, difusão de versões e custos
│   │   └── test/                   # Suíte Vitest (isolamento, aprovações, Drive, velocidade, E2E)
│   └── web/                        # Aplicação Next.js 15 App Router (@lagos/web)
│       └── src/
│           ├── app/                # Páginas /, /login, /producoes, /fila, /admin, /projetos/[projectId]/*
│           ├── components/         # TopNavbar, Step1..Step4, DeleteProductionModal, FinOps, Diff, Providers
│           └── lib/                # Cliente API autenticado e dicionário completo PT / EN
├── packages/
│   ├── shared/                     # Constantes, regras de domínio, permissões, dicionário PT-BR e schemas Zod
│   └── video-engine/               # Composições Remotion, cenas animadas, radar Lagos e cálculo de frames
├── docs/                           # Arquitetura, requisitos, guias Cloud Run / Netlify e planilhas/PDFs exemplo
├── scripts/                        # Script de inicialização unificada para Cloud Run (start-cloudrun.sh)
├── cloudbuild.yaml                 # Pipeline Google Cloud Build -> Cloud Run
├── docker-compose.yml              # PostgreSQL 16 + MinIO locais opcionais
├── Dockerfile                      # Container Node 20 + Chromium + FFmpeg + espeak-ng
├── netlify.toml                    # Configuração de deploy Netlify
├── .env.example                    # Modelo seguro de variáveis de ambiente
└── package.json                    # Scripts raiz dos 4 workspaces npm
```

---

## 3. Clientes Configuráveis e Perfis de Acesso

### Clientes pré-configurados no `seed` (100% orientados por configuração)

| Cliente / Workspace | Slug | Categoria | Subpasta oficial no Google Drive | Status inicial |
| :--- | :--- | :--- | :--- | :--- |
| **FEBRABAN** | `febraban` | Relatórios Executivos | `FEBRABAN` | Ativo |
| **Governo de Sergipe** | `gov-sergipe` | Monitoramento Institucional | `GOV SERGIPE` | Ativo |
| **Institucional Lagos** | `lagos-institucional` | Comunicação Interna | `Institucional Lagos` | Ativo *(uso interno)* |
| **CNSEG** | `cnseg` | A definir | `CNSEG` | Configuração inicial (`SETUP_PENDING`) |
| **ROADIS** | `roadis` | A definir | `ROADIS` | Configuração inicial (`SETUP_PENDING`) |
| **ÚNICO** | `unico` | A definir | `ÚNICO` | Configuração inicial (`SETUP_PENDING`) |

> **Novos clientes sem alteração de código:** Administradores podem cadastrar novos clientes diretamente na interface (`/admin`) informando marca, formatos, periodicidades, regras e subpasta de destino.

### Perfis de Acesso

- **Administrador Lagos (`ADMIN_LAGOS`):** Acesso global aos clientes, cadastro zero-code de novos clientes, gestão de usuários/permissões, configuração da pasta raiz no Drive e aprovações.
- **Gestão de Projetos (`GESTAO_PROJETOS`):** Configuração da pasta oficial do Google Drive e acompanhamento global de entregas e fila.
- **Analista (`ANALISTA`):** Ingestão de dados (PDFs, `.xlsx`/`.csv`, Google Sheets, conectores API), edição livre ou via prompt do roteiro, ajuste de velocidade (`0.75x–1.50x`), solicitação de renderização, exclusão de vídeos reprovados e disparo de entregas.
- **Aprovador (`APROVADOR`):** Aprovação obrigatória do roteiro antes da renderização e aprovação humana final do vídeo antes da exportação.
- **Cliente (`CLIENTE_VIEW`):** Visualização somente leitura exclusiva de produções finalizadas/aprovadas do seu próprio contexto (opcional por cliente).

---

## 4. Regras Inquebráveis da Operação

1. **Isolamento Multi-Projeto (RLS):** Dados, documentos, roteiros, renderizações, logs e custos são isolados por projeto via PostgreSQL Row-Level Security. Nenhum usuário acessa contextos não autorizados.
2. **Human-in-the-Loop Obrigatório:** Nenhum vídeo é renderizado sem aprovação do roteiro e nenhuma saída é exportada para o Google Drive sem aprovação humana final registrada com checklist conferido.
3. **Co-branding Obrigatório:** Todas as saídas (`VIDEO`, `MOTION`, `POST`, `CARROSSEL`, `AUDIO`) exibem obrigatoriamente a identidade visual do cliente combinada com a marca **Lagos Data Intelligence**, sem opção de desativação.
4. **Trava de Avatar Ilustrado / Cartoon:** O avatar estilo cartoon/anime é estritamente restrito ao workspace interno **Institucional Lagos**. O sistema bloqueia tecnicamente (HTTP `403`) seu uso ou envio para pastas de clientes externos.
5. **Roteamento Oficial no Google Drive:** Ao clicar em **"Exportação"** após aprovação final, o backend resolve ou cria automaticamente a subpasta do cliente dentro da pasta raiz oficial configurada em `GOOGLE_DRIVE_ROOT_FOLDER_ID` (`1uOLoQ0__JO6i2RPfOChOneIePMkVWvm5`) e realiza o upload padronizado (`[CLIENTE]_[PERIODO]_[TITULO]_v[VERSAO].mp4`).
6. **Sincronia Narração ↔ Cenas & Velocidade:** O controle de ritmo (`0.75x` a `1.50x`, global e por cena) mantém áudio, legendas `.vtt`/`.srt`, animações e `durationInFrames` sincronizados da prévia até o MP4 final.
7. **Rastreabilidade e Auditoria:** Indicadores numéricos permanecem travados na fonte (PDF/planilha), com citação explícita por cena e log completo em `change_history`.

---

## 5. Como Rodar Localmente

### Pré-requisitos
- **Node.js `>= 20.0.0`** e **npm**
- *(Opcional)* **Docker Desktop** caso prefira rodar PostgreSQL 16 e MinIO S3 externos em vez do modo local embutido (**PGlite + Storage em disco**).

### Passo a passo

1. **Clone o repositório e instale as dependências:**
   ```bash
   git clone https://github.com/martinsana-besst/lagos-video-studio.git
   cd lagos-video-studio
   npm install
   ```

2. **Configure as variáveis de ambiente:**
   - Copie `.env.example` para `.env` na raiz e ajuste as chaves que desejar usar (em desenvolvimento local, os fallbacks funcionam mesmo sem chaves pagas):
     ```bash
     cp .env.example .env
     ```
     *(No Windows PowerShell: `Copy-Item .env.example .env`)*
   - Garanta o proxy local da interface Web criando `apps/web/.env.local` com:
     ```env
     API_URL=http://127.0.0.1:4001
     API_INTERNAL_URL=http://127.0.0.1:4001
     NEXT_PUBLIC_API_URL=http://127.0.0.1:4001
     ```

3. **Banco de dados (Drizzle Schema + RLS):**
   - **Modo rápido (padrão sem `DATABASE_URL`):** O servidor utiliza o **PGlite** em `.data/pgdata` e aplica automaticamente todas as tabelas e políticas `FORCE ROW LEVEL SECURITY` via [apps/api/src/db/rls.ts](apps/api/src/db/rls.ts).
   - **Modo Docker (PostgreSQL 16 + MinIO S3 opcionais):**
     ```bash
     docker compose up -d
     ```
     Em seguida, defina `DATABASE_URL=postgresql://lagos:lagos@localhost:5432/lagos_studio` no `.env`.

4. **Compile todos os workspaces e popule o banco com o seed oficial:**
   ```bash
   npm run build
   npm run seed
   ```
   > O comando `npm run seed` cria os **13 integrantes oficiais da equipe Lagos** (com **Wanessa · Análise de Dados** como padrão de abertura, senha padrão `Senha@123`) e os **6 contextos oficiais**.

5. **Inicie os servidores de desenvolvimento em dois terminais:**
   ```bash
   # Terminal 1 — API Fastify (porta 4001)
   npm run dev:api

   # Terminal 2 — Web Next.js (porta 3000)
   npm run dev:web
   ```

6. Acesse **[http://localhost:3000/login](http://localhost:3000/login)** no navegador e entre com 1 clique como **Wanessa (`ADMIN_LAGOS`)** ou selecione qualquer perfil da equipe.

---

## 6. Como Publicar no Google Cloud Run

O projeto está empacotado em container único ([Dockerfile](Dockerfile)) com Node 20, Chromium, FFmpeg e `espeak-ng`, além de pipeline pronto em [cloudbuild.yaml](cloudbuild.yaml). Consulte também [docs/deploy-gcp.md](docs/deploy-gcp.md).

1. **Habilite os serviços no seu projeto GCP:**
   ```bash
   gcloud services enable \
     run.googleapis.com \
     cloudbuild.googleapis.com \
     artifactregistry.googleapis.com \
     storage.googleapis.com \
     drive.googleapis.com \
     sheets.googleapis.com \
     generativelanguage.googleapis.com
   ```

2. **Crie um bucket no Cloud Storage (opcional para persistência em produção via S3 Interop):**
   ```bash
   gcloud storage buckets create gs://SEU-BUCKET-LAGOS-VIDEOS --location=southamerica-east1
   ```

3. **Faça o deploy direto a partir da raiz do repositório:**
   ```bash
   gcloud run deploy lagos-video-studio \
     --source . \
     --region southamerica-east1 \
     --memory 4Gi \
     --cpu 2 \
     --timeout 900 \
     --allow-unauthenticated
   ```

4. **Configure as variáveis de ambiente e segredos no Cloud Run** (`JWT_SECRET`, `STORAGE_SIGNING_SECRET`, `WEB_ORIGIN`, `DATABASE_URL`, `GEMINI_API_KEY`, `ELEVENLABS_API_KEY`, `GOOGLE_SERVICE_ACCOUNT_JSON`, `GOOGLE_DRIVE_ROOT_FOLDER_ID=1uOLoQ0__JO6i2RPfOChOneIePMkVWvm5`) via Console ou Secret Manager.

---

## 7. Como Rodar os Testes Automatizados

Execute as suítes rápidas da API (isolamento RLS, aprovações obrigatórias, compilação semanal 7 dias e Governo de Sergipe, trimestral e tendências, planilhas/Google Sheets/modo híbrido, onboarding zero-code e 5 formatos, avatar cartoon/HeyGen/custos/diff, série modular de 5 vídeos, sugestões IA/exclusão/legendas `.vtt`, roteamento Google Drive e controle de velocidade):

```bash
npx --workspace=@lagos/api vitest run \
  test/isolation.test.ts \
  test/export-approval-gate.test.ts \
  test/weekly-and-sergipe.test.ts \
  test/quarterly-and-trends.test.ts \
  test/spreadsheets-and-hybrid.test.ts \
  test/onboarding-and-formats.test.ts \
  test/avatar-costs-batch-diff.test.ts \
  test/febraban-series-and-studio-complete.test.ts \
  test/studio-v21-improvements.test.ts \
  test/google-drive-routing.test.ts \
  test/speech-rate-control.test.ts
```

Para executar a suíte completa **incluindo renderização real MP4 com Remotion + FFmpeg** (`test/febraban-monthly-e2e.test.ts`):

```bash
npm test
```

---

**Lagos Data Intelligence** · Uso interno e operação multi-cliente.
