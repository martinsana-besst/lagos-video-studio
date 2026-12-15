/**
 * Adapter de integração com Google Drive para exportação e entrega de produções da plataforma Lagos.
 * Implementa `GoogleDriveRestAdapter` (autenticação via Service Account JWT RS256 e API REST v3)
 * e `LocalDriveOutboxAdapter` como fallback local em disco quando credenciais não estão presentes.
 */
import fs from 'node:fs';
import path from 'node:path';
import { importPKCS8, SignJWT } from 'jose';

/**
 * Resultado retornado após o upload de um artefato exportado para o Drive ou outbox local.
 */
export interface DriveUploadResult {
  driveFileId: string;
  driveFolderId: string;
  driveWebViewLink: string;
  providerMode: 'google-drive-api' | 'local-drive-outbox';
}

/**
 * Resultado retornado após mover ou entregar um arquivo na pasta do cliente.
 */
export interface DriveMoveResult {
  clientDriveFolderId: string;
  clientDriveFileId: string;
  clientShareLink: string;
  providerMode: 'google-drive-api' | 'local-drive-outbox';
}

/**
 * Resultado da verificação ou criação da subpasta dedicada do projeto no Drive.
 */
export interface DriveSubfolderResult {
  folderId: string;
  folderName: string;
  webViewLink: string;
  created?: boolean;
  providerMode: 'google-drive-api' | 'local-drive-outbox';
}

/**
 * Contrato de provedor para gerenciamento de subpastas, upload e entrega de arquivos no Drive.
 */
export interface DriveProvider {
  ensureClientSubfolder(params: {
    rootFolderId: string;
    subfolderName: string;
    cachedSubfolderId?: string | null;
  }): Promise<DriveSubfolderResult>;
  uploadExportedVideo(params: {
    folderId: string;
    filename: string;
    mp4Buffer: Buffer;
    mimeType?: string;
    metadata: Record<string, unknown>;
  }): Promise<DriveUploadResult>;
  moveExportToClientFolder(params: {
    sourceFolderId: string;
    sourceFileId: string;
    targetClientFolderId: string;
    filename: string;
    metadata: Record<string, unknown>;
  }): Promise<DriveMoveResult>;
}

/**
 * Alias de compatibilidade para `DriveProvider`.
 */
export type DriveService = DriveProvider;

/**
 * Normaliza nomes de pastas removendo acentos e espaços para comparação tolerante.
 */
function normalizeFolderCompare(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

/**
 * Higieniza segmentos de nome de subpasta para uso seguro no sistema de arquivos local.
 */
function sanitizeSubfolderSegment(name: string): string {
  return (
    name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .toUpperCase() || 'CLIENTE'
  );
}

/**
 * Implementação local em disco do `DriveProvider` para desenvolvimento e testes sem acesso à API do Google.
 */
export class LocalDriveOutboxAdapter implements DriveProvider {
  constructor(private readonly outboxRoot: string) {
    fs.mkdirSync(this.outboxRoot, { recursive: true });
  }

  /**
   * Garante a existência da subpasta do projeto dentro do diretório outbox local.
   */
  async ensureClientSubfolder(params: {
    rootFolderId: string;
    subfolderName: string;
    cachedSubfolderId?: string | null;
  }): Promise<DriveSubfolderResult> {
    if (
      params.cachedSubfolderId &&
      params.cachedSubfolderId.startsWith(`${params.rootFolderId}/`)
    ) {
      const cachedSegments = params.cachedSubfolderId.split('/').filter(Boolean);
      const cachedPath = path.join(this.outboxRoot, ...cachedSegments);
      fs.mkdirSync(cachedPath, { recursive: true });
      return {
        folderId: params.cachedSubfolderId,
        folderName: params.subfolderName.trim(),
        webViewLink: `https://drive.google.com/drive/folders/${params.rootFolderId}`,
        created: false,
        providerMode: 'local-drive-outbox',
      };
    }

    const safeSub = sanitizeSubfolderSegment(params.subfolderName);
    const folderId = `${params.rootFolderId}/${safeSub}`;
    const folderPath = path.join(this.outboxRoot, params.rootFolderId, safeSub);
    const existed = fs.existsSync(folderPath);
    fs.mkdirSync(folderPath, { recursive: true });
    return {
      folderId,
      folderName: params.subfolderName.trim(),
      webViewLink: `https://drive.google.com/drive/folders/${params.rootFolderId}`,
      created: !existed,
      providerMode: 'local-drive-outbox',
    };
  }

  /**
   * Grava o arquivo exportado e seu manifesto JSON na pasta outbox local.
   */
  async uploadExportedVideo(params: {
    folderId: string;
    filename: string;
    mp4Buffer: Buffer;
    metadata: Record<string, unknown>;
  }): Promise<DriveUploadResult> {
    const segments = params.folderId.split('/').filter(Boolean);
    const folderPath = path.join(this.outboxRoot, ...segments);
    fs.mkdirSync(folderPath, { recursive: true });
    const filePath = path.join(folderPath, params.filename);
    fs.writeFileSync(filePath, params.mp4Buffer);
    fs.writeFileSync(
      `${filePath}.manifest.json`,
      JSON.stringify(
        {
          folderId: params.folderId,
          filename: params.filename,
          sizeBytes: params.mp4Buffer.length,
          exportedAt: new Date().toISOString(),
          ...params.metadata,
        },
        null,
        2,
      ),
    );

    const driveFileId = `local_${segments.join('_')}_${Date.now()}`;
    const rootId = segments[0] || params.folderId;
    return {
      driveFileId,
      driveFolderId: params.folderId,
      driveWebViewLink: `https://drive.google.com/drive/folders/${rootId}`,
      providerMode: 'local-drive-outbox',
    };
  }

  /**
   * Copia o arquivo para a pasta de destino do cliente no outbox local com manifesto de entrega.
   */
  async moveExportToClientFolder(params: {
    sourceFolderId: string;
    sourceFileId: string;
    targetClientFolderId: string;
    filename: string;
    metadata: Record<string, unknown>;
  }): Promise<DriveMoveResult> {
    const srcPath = path.join(
      this.outboxRoot,
      ...params.sourceFolderId.split('/').filter(Boolean),
      params.filename,
    );
    const dstDir = path.join(
      this.outboxRoot,
      ...params.targetClientFolderId.split('/').filter(Boolean),
    );
    fs.mkdirSync(dstDir, { recursive: true });
    const dstPath = path.join(dstDir, params.filename);
    if (fs.existsSync(srcPath)) {
      fs.copyFileSync(srcPath, dstPath);
    } else {
      fs.writeFileSync(dstPath, Buffer.from(JSON.stringify(params.metadata, null, 2), 'utf8'));
    }
    fs.writeFileSync(
      `${dstPath}.delivery-manifest.json`,
      JSON.stringify(
        {
          sourceFolderId: params.sourceFolderId,
          sourceFileId: params.sourceFileId,
          targetClientFolderId: params.targetClientFolderId,
          deliveredAt: new Date().toISOString(),
          ...params.metadata,
        },
        null,
        2,
      ),
    );
    const clientDriveFileId = `local_client_${params.targetClientFolderId}_${Date.now()}`;
    return {
      clientDriveFolderId: params.targetClientFolderId,
      clientDriveFileId,
      clientShareLink: `https://drive.google.com/drive/folders/${params.targetClientFolderId}?usp=sharing`,
      providerMode: 'local-drive-outbox',
    };
  }
}

interface ServiceAccountJson {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

/**
 * Adapter oficial para Google Drive API v3 usando Service Account (ou provedor de token injetado),
 * com fallback automático para `LocalDriveOutboxAdapter` quando não há credenciais configuradas.
 */
export class GoogleDriveRestAdapter implements DriveProvider {
  private readonly fallback: LocalDriveOutboxAdapter;

  constructor(
    private readonly serviceAccountRawJson: string,
    outboxRoot: string,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly tokenProvider?: () => Promise<string>,
  ) {
    this.fallback = new LocalDriveOutboxAdapter(outboxRoot);
  }

  /**
   * Resolve o token OAuth2 via provedor customizado ou trocando um JWT assinado pela Service Account.
   */
  private async resolveAccessToken(): Promise<string> {
    if (this.tokenProvider) {
      return this.tokenProvider();
    }
    const sa = JSON.parse(this.serviceAccountRawJson) as ServiceAccountJson;
    return this.getAccessToken(sa);
  }

  /**
   * Emite assertion JWT RS256 e obtém `access_token` OAuth2 para o escopo `drive`.
   */
  private async getAccessToken(sa: ServiceAccountJson): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    const privateKey = await importPKCS8(sa.private_key, 'RS256');
    const assertion = await new SignJWT({
      scope: 'https://www.googleapis.com/auth/drive',
    })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
      .setIssuer(sa.client_email)
      .setAudience(sa.token_uri || 'https://oauth2.googleapis.com/token')
      .setIssuedAt(now)
      .setExpirationTime(now + 3600)
      .sign(privateKey);

    const res = await this.fetchImpl(sa.token_uri || 'https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
    });
    if (!res.ok) {
      throw new Error(`Google OAuth2 failed: ${res.status}`);
    }
    const json = (await res.json()) as { access_token: string };
    return json.access_token;
  }

  /**
   * Localiza ou cria a subpasta do cliente dentro da pasta raiz oficial no Google Drive (suporta Shared Drives).
   */
  async ensureClientSubfolder(params: {
    rootFolderId: string;
    subfolderName: string;
    cachedSubfolderId?: string | null;
  }): Promise<DriveSubfolderResult> {
    if (!this.serviceAccountRawJson && !this.tokenProvider) {
      return this.fallback.ensureClientSubfolder(params);
    }

    const accessToken = await this.resolveAccessToken();
    const targetName = params.subfolderName.trim();

    // Revalida o ID em cache para confirmar que a pasta existe, não foi excluída e pertence à pasta raiz
    if (
      params.cachedSubfolderId &&
      params.cachedSubfolderId !== params.rootFolderId &&
      !params.cachedSubfolderId.includes('/')
    ) {
      const checkRes = await this.fetchImpl(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(params.cachedSubfolderId)}?supportsAllDrives=true&fields=id,name,trashed,parents,webViewLink`,
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      if (checkRes.ok) {
        const cached = (await checkRes.json()) as {
          id?: string;
          name?: string;
          trashed?: boolean;
          parents?: string[];
          webViewLink?: string;
        };
        const insideRoot = !cached.parents || cached.parents.includes(params.rootFolderId);
        if (cached.id && !cached.trashed && insideRoot) {
          return {
            folderId: cached.id,
            folderName: cached.name || targetName,
            webViewLink:
              cached.webViewLink || `https://drive.google.com/drive/folders/${cached.id}`,
            created: false,
            providerMode: 'google-drive-api',
          };
        }
      }
    }

    const q = `'${params.rootFolderId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;

    const listRes = await this.fetchImpl(
      `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&pageSize=200&supportsAllDrives=true&includeItemsFromAllDrives=true&fields=files(id,name,webViewLink)`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (listRes.ok) {
      const listed = (await listRes.json()) as {
        files?: Array<{ id: string; name: string; webViewLink?: string }>;
      };
      const files = listed.files ?? [];
      const exactMatch = files.find((f) => f.name.trim() === targetName);
      const normalizedTarget = normalizeFolderCompare(targetName);
      const existing =
        exactMatch ?? files.find((f) => normalizeFolderCompare(f.name) === normalizedTarget);
      if (existing) {
        return {
          folderId: existing.id,
          folderName: existing.name,
          webViewLink:
            existing.webViewLink || `https://drive.google.com/drive/folders/${existing.id}`,
          created: false,
          providerMode: 'google-drive-api',
        };
      }
    }

    const createRes = await this.fetchImpl(
      'https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id,name,webViewLink',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: targetName,
          mimeType: 'application/vnd.google-apps.folder',
          parents: [params.rootFolderId],
        }),
      },
    );
    if (!createRes.ok) {
      const txt = await createRes.text();
      throw new Error(`Google Drive subfolder error (${createRes.status}): ${txt}`);
    }
    const created = (await createRes.json()) as { id: string; name: string; webViewLink?: string };
    return {
      folderId: created.id,
      folderName: created.name,
      webViewLink: created.webViewLink || `https://drive.google.com/drive/folders/${created.id}`,
      created: true,
      providerMode: 'google-drive-api',
    };
  }

  /**
   * Realiza upload multipart (metadados + conteúdo binário) do vídeo/artefato para o Google Drive.
   */
  async uploadExportedVideo(params: {
    folderId: string;
    filename: string;
    mp4Buffer: Buffer;
    mimeType?: string;
    metadata: Record<string, unknown>;
  }): Promise<DriveUploadResult> {
    if (!this.serviceAccountRawJson && !this.tokenProvider) {
      return this.fallback.uploadExportedVideo(params);
    }

    const accessToken = await this.resolveAccessToken();
    const boundary = `lagos_boundary_${Date.now()}`;
    const metadataJson = JSON.stringify({
      name: params.filename,
      parents: [params.folderId],
    });
    const contentType = params.mimeType || 'video/mp4';

    const part1 = Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadataJson}\r\n--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`,
      'utf8',
    );
    const part3 = Buffer.from(`\r\n--${boundary}--`, 'utf8');
    const body = Buffer.concat([part1, params.mp4Buffer, part3]);

    const res = await this.fetchImpl(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,webViewLink',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body,
      },
    );

    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Google Drive upload error (${res.status}): ${txt}`);
    }

    const json = (await res.json()) as { id: string; webViewLink?: string };
    return {
      driveFileId: json.id,
      driveFolderId: params.folderId,
      driveWebViewLink: json.webViewLink || `https://drive.google.com/file/d/${json.id}/view`,
      providerMode: 'google-drive-api',
    };
  }

  /**
   * Move o arquivo exportado para a pasta final do cliente alterando os parents via PATCH no Drive.
   */
  async moveExportToClientFolder(params: {
    sourceFolderId: string;
    sourceFileId: string;
    targetClientFolderId: string;
    filename: string;
    metadata: Record<string, unknown>;
  }): Promise<DriveMoveResult> {
    if (!this.serviceAccountRawJson && !this.tokenProvider) {
      return this.fallback.moveExportToClientFolder(params);
    }

    const accessToken = await this.resolveAccessToken();
    const res = await this.fetchImpl(
      `https://www.googleapis.com/drive/v3/files/${params.sourceFileId}?addParents=${encodeURIComponent(params.targetClientFolderId)}&removeParents=${encodeURIComponent(params.sourceFolderId)}&supportsAllDrives=true&fields=id,webViewLink`,
      {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Google Drive move error (${res.status}): ${txt}`);
    }
    const json = (await res.json()) as { id: string; webViewLink?: string };
    return {
      clientDriveFolderId: params.targetClientFolderId,
      clientDriveFileId: json.id,
      clientShareLink: json.webViewLink || `https://drive.google.com/file/d/${json.id}/view`,
      providerMode: 'google-drive-api',
    };
  }
}
