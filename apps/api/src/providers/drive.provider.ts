import fs from 'node:fs';
import path from 'node:path';
import { importPKCS8, SignJWT } from 'jose';

export interface DriveUploadResult {
  driveFileId: string;
  driveFolderId: string;
  driveWebViewLink: string;
  providerMode: 'google-drive-api' | 'local-drive-outbox';
}

export interface DriveMoveResult {
  clientDriveFolderId: string;
  clientDriveFileId: string;
  clientShareLink: string;
  providerMode: 'google-drive-api' | 'local-drive-outbox';
}

export interface DriveProvider {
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

export class LocalDriveOutboxAdapter implements DriveProvider {
  constructor(private readonly outboxRoot: string) {
    fs.mkdirSync(this.outboxRoot, { recursive: true });
  }

  async uploadExportedVideo(params: {
    folderId: string;
    filename: string;
    mp4Buffer: Buffer;
    metadata: Record<string, unknown>;
  }): Promise<DriveUploadResult> {
    const folderPath = path.join(this.outboxRoot, params.folderId);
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

    const driveFileId = `local_${params.folderId}_${Date.now()}`;
    return {
      driveFileId,
      driveFolderId: params.folderId,
      driveWebViewLink: `https://drive.google.com/drive/folders/${params.folderId}`,
      providerMode: 'local-drive-outbox',
    };
  }

  async moveExportToClientFolder(params: {
    sourceFolderId: string;
    sourceFileId: string;
    targetClientFolderId: string;
    filename: string;
    metadata: Record<string, unknown>;
  }): Promise<DriveMoveResult> {
    const srcPath = path.join(this.outboxRoot, params.sourceFolderId, params.filename);
    const dstDir = path.join(this.outboxRoot, params.targetClientFolderId);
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

export class GoogleDriveRestAdapter implements DriveProvider {
  private readonly fallback: LocalDriveOutboxAdapter;

  constructor(
    private readonly serviceAccountRawJson: string,
    outboxRoot: string,
  ) {
    this.fallback = new LocalDriveOutboxAdapter(outboxRoot);
  }

  private async getAccessToken(sa: ServiceAccountJson): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    const privateKey = await importPKCS8(sa.private_key, 'RS256');
    const assertion = await new SignJWT({
      scope: 'https://www.googleapis.com/auth/drive.file',
    })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
      .setIssuer(sa.client_email)
      .setAudience(sa.token_uri || 'https://oauth2.googleapis.com/token')
      .setIssuedAt(now)
      .setExpirationTime(now + 3600)
      .sign(privateKey);

    const res = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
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

  async uploadExportedVideo(params: {
    folderId: string;
    filename: string;
    mp4Buffer: Buffer;
    mimeType?: string;
    metadata: Record<string, unknown>;
  }): Promise<DriveUploadResult> {
    if (!this.serviceAccountRawJson) {
      return this.fallback.uploadExportedVideo(params);
    }

    const sa = JSON.parse(this.serviceAccountRawJson) as ServiceAccountJson;
    const accessToken = await this.getAccessToken(sa);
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

    const res = await fetch(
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

  async moveExportToClientFolder(params: {
    sourceFolderId: string;
    sourceFileId: string;
    targetClientFolderId: string;
    filename: string;
    metadata: Record<string, unknown>;
  }): Promise<DriveMoveResult> {
    if (!this.serviceAccountRawJson) {
      return this.fallback.moveExportToClientFolder(params);
    }

    const sa = JSON.parse(this.serviceAccountRawJson) as ServiceAccountJson;
    const accessToken = await this.getAccessToken(sa);
    const res = await fetch(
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
