/**
 * Carregador centralizado de configurações e variáveis de ambiente do backend da plataforma Lagos.
 * Lê o arquivo `.env` na raiz do monorepo (quando presente) e resolve valores padrão
 * para banco de dados, segurança JWT/Storage, integrações de IA, TTS, HeyGen, Google e Chromium.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
/**
 * Caminho absoluto da raiz do monorepo Lagos Video Studio.
 */
export const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');

/**
 * Estrutura tipada de configuração utilizada por toda a API Lagos.
 */
export interface AppConfig {
  port: number;
  webOrigin: string;
  jwtSecret: string;
  storageSigningSecret: string;
  databaseUrl: string;
  pgliteDataDir: string;
  s3Endpoint: string;
  s3Region: string;
  s3Bucket: string;
  s3AccessKeyId: string;
  s3SecretAccessKey: string;
  localS3Dir: string;
  localDriveOutboxDir: string;
  openAiApiKey: string;
  openAiModel: string;
  geminiApiKey: string;
  geminiModel: string;
  anthropicApiKey: string;
  anthropicModel: string;
  elevenLabsApiKey: string;
  heygenApiKey: string;
  googleServiceAccountJson: string;
  defaultDriveExportFolderId: string;
  chromeExecutablePath: string | null;
}

/**
 * Carrega variáveis de ambiente do arquivo `.env` da raiz (sem sobrescrever variáveis já definidas)
 * e retorna o objeto `AppConfig` consolidado com eventuais sobrescritas.
 */
export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const envPath = path.join(REPO_ROOT, '.env');
  if (fs.existsSync(envPath)) {
    // Faz o parsing manual do .env para suportar execução direta sem dependências extras
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key && !(key in process.env)) {
        process.env[key] = val;
      }
    }
  }

  // Determina o executável padrão do Chrome/Chromium conforme o sistema operacional
  const defaultChrome =
    process.env.CHROME_EXECUTABLE_PATH ||
    (process.platform === 'win32'
      ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
      : fs.existsSync('/usr/bin/chromium')
        ? '/usr/bin/chromium'
        : '/usr/bin/chromium-browser');

  return {
    port: Number(process.env.PORT || 4001),
    webOrigin: process.env.WEB_ORIGIN || 'http://localhost:3000',
    jwtSecret: process.env.JWT_SECRET || 'lagos-dev-jwt-secret-change-in-production-32chars',
    storageSigningSecret:
      process.env.STORAGE_SIGNING_SECRET || 'lagos-dev-storage-signing-secret-change-prod',
    databaseUrl: process.env.DATABASE_URL || '',
    pgliteDataDir: process.env.PGLITE_DATA_DIR || path.join(REPO_ROOT, '.data', 'pgdata'),
    s3Endpoint: process.env.S3_ENDPOINT || '',
    s3Region: process.env.S3_REGION || 'us-east-1',
    s3Bucket: process.env.S3_BUCKET || 'lagos-studio',
    s3AccessKeyId: process.env.S3_ACCESS_KEY_ID || '',
    s3SecretAccessKey: process.env.S3_SECRET_ACCESS_KEY || '',
    localS3Dir: process.env.LOCAL_S3_DIR || path.join(REPO_ROOT, '.data', 's3-bucket'),
    localDriveOutboxDir:
      process.env.LOCAL_DRIVE_OUTBOX_DIR || path.join(REPO_ROOT, '.data', 'google-drive-outbox'),
    openAiApiKey: process.env.OPENAI_API_KEY || '',
    openAiModel: process.env.OPENAI_MODEL || 'gpt-4o-mini',
    geminiApiKey: process.env.GEMINI_API_KEY || '',
    geminiModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
    anthropicApiKey: process.env.ANTHROPIC_API_KEY || '',
    anthropicModel: process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-20250514',
    elevenLabsApiKey: process.env.ELEVENLABS_API_KEY || '',
    heygenApiKey: process.env.HEYGEN_API_KEY || '',
    googleServiceAccountJson: process.env.GOOGLE_SERVICE_ACCOUNT_JSON || '',
    defaultDriveExportFolderId:
      process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID ||
      process.env.DEFAULT_DRIVE_EXPORT_FOLDER_ID ||
      '1uOLoQ0__JO6i2RPfOChOneIePMkVWvm5',
    chromeExecutablePath: defaultChrome,
    ...overrides,
  };
}
