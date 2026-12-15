import fs from 'node:fs';
import path from 'node:path';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { signStorageKey, verifyStorageSignature } from '../lib/crypto.js';

export type StorageCategory = 'pdfs' | 'audio' | 'renders' | 'spreadsheets';

export interface StorageProvider {
  putObject(params: {
    projectId: string;
    category: StorageCategory;
    productionId: string;
    filename: string;
    body: Buffer;
    contentType: string;
  }): Promise<{ key: string }>;
  getObjectBuffer(projectId: string, key: string): Promise<Buffer>;
  deleteObject(projectId: string, key: string): Promise<boolean>;
  deleteProductionObjects(projectId: string, productionId: string): Promise<number>;
  getPresignedReadUrl(projectId: string, key: string, baseUrl: string): Promise<string>;
  verifyLocalUrl(key: string, expiresAtMs: number, sig: string): boolean;
}

function assertKeyBelongsToProject(projectId: string, key: string): void {
  const expectedPrefix = `projects/${projectId}/`;
  if (!key.startsWith(expectedPrefix) || key.includes('..')) {
    throw new Error(`FORBIDDEN_STORAGE_KEY: Chave ${key} não pertence ao projeto ${projectId}`);
  }
}

export class LocalS3CompatibleAdapter implements StorageProvider {
  constructor(
    private readonly rootDir: string,
    private readonly signingSecret: string,
  ) {
    fs.mkdirSync(this.rootDir, { recursive: true });
  }

  async putObject(params: {
    projectId: string;
    category: StorageCategory;
    productionId: string;
    filename: string;
    body: Buffer;
    contentType: string;
  }): Promise<{ key: string }> {
    const safeName = params.filename.replace(/[^a-zA-Z0-9._-]/g, '_');
    const key = `projects/${params.projectId}/${params.category}/${params.productionId}/${safeName}`;
    const fullPath = path.join(this.rootDir, ...key.split('/'));
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, params.body);
    return { key };
  }

  async getObjectBuffer(projectId: string, key: string): Promise<Buffer> {
    assertKeyBelongsToProject(projectId, key);
    const fullPath = path.join(this.rootDir, ...key.split('/'));
    if (!fs.existsSync(fullPath)) {
      throw new Error(`STORAGE_NOT_FOUND: ${key}`);
    }
    return fs.readFileSync(fullPath);
  }

  async deleteObject(projectId: string, key: string): Promise<boolean> {
    assertKeyBelongsToProject(projectId, key);
    const fullPath = path.join(this.rootDir, ...key.split('/'));
    if (!fs.existsSync(fullPath)) return false;
    fs.rmSync(fullPath, { force: true });
    return true;
  }

  async deleteProductionObjects(projectId: string, productionId: string): Promise<number> {
    const categories: StorageCategory[] = ['pdfs', 'audio', 'renders', 'spreadsheets'];
    let removed = 0;
    for (const category of categories) {
      const dir = path.join(this.rootDir, 'projects', projectId, category, productionId);
      if (fs.existsSync(dir)) {
        const entries = fs.readdirSync(dir);
        removed += entries.length;
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
    return removed;
  }

  async getPresignedReadUrl(projectId: string, key: string, baseUrl: string): Promise<string> {
    assertKeyBelongsToProject(projectId, key);
    const expiresAtMs = Date.now() + 60 * 60 * 1000;
    const sig = signStorageKey(key, expiresAtMs, this.signingSecret);
    const url = new URL('/api/storage/object', baseUrl);
    url.searchParams.set('projectId', projectId);
    url.searchParams.set('key', key);
    url.searchParams.set('expires', String(expiresAtMs));
    url.searchParams.set('sig', sig);
    return url.toString();
  }

  verifyLocalUrl(key: string, expiresAtMs: number, sig: string): boolean {
    return verifyStorageSignature(key, expiresAtMs, sig, this.signingSecret);
  }
}

export class S3StorageAdapter implements StorageProvider {
  private readonly client: S3Client;

  constructor(
    private readonly bucket: string,
    endpoint: string,
    region: string,
    accessKeyId: string,
    secretAccessKey: string,
  ) {
    this.client = new S3Client({
      region,
      endpoint: endpoint || undefined,
      forcePathStyle: Boolean(endpoint),
      credentials: { accessKeyId, secretAccessKey },
    });
  }

  async putObject(params: {
    projectId: string;
    category: StorageCategory;
    productionId: string;
    filename: string;
    body: Buffer;
    contentType: string;
  }): Promise<{ key: string }> {
    const safeName = params.filename.replace(/[^a-zA-Z0-9._-]/g, '_');
    const key = `projects/${params.projectId}/${params.category}/${params.productionId}/${safeName}`;
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: params.body,
        ContentType: params.contentType,
      }),
    );
    return { key };
  }

  async getObjectBuffer(projectId: string, key: string): Promise<Buffer> {
    assertKeyBelongsToProject(projectId, key);
    const res = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
    );
    const chunks: Uint8Array[] = [];
    const body = res.Body as AsyncIterable<Uint8Array>;
    for await (const chunk of body) {
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  async deleteObject(projectId: string, key: string): Promise<boolean> {
    assertKeyBelongsToProject(projectId, key);
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: key,
      }),
    );
    return true;
  }

  async deleteProductionObjects(projectId: string, productionId: string): Promise<number> {
    const categories: StorageCategory[] = ['pdfs', 'audio', 'renders', 'spreadsheets'];
    let removed = 0;
    for (const category of categories) {
      const prefix = `projects/${projectId}/${category}/${productionId}/`;
      const listed = await this.client.send(
        new ListObjectsV2Command({
          Bucket: this.bucket,
          Prefix: prefix,
        }),
      );
      for (const obj of listed.Contents ?? []) {
        if (obj.Key) {
          await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: obj.Key }));
          removed += 1;
        }
      }
    }
    return removed;
  }

  async getPresignedReadUrl(projectId: string, key: string): Promise<string> {
    assertKeyBelongsToProject(projectId, key);
    return getSignedUrl(
      this.client,
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      { expiresIn: 3600 },
    );
  }

  verifyLocalUrl(): boolean {
    return false;
  }
}
