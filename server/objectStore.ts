import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync, existsSync } from "fs";
import { dirname, join } from "path";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

export type ObjectStoreObject = {
  key: string;
  body: Buffer;
  contentType: string | null;
  metadata: Record<string, string> | null;
};

export interface ObjectStore {
  putObject(args: {
    key: string;
    body: Buffer | string;
    contentType?: string | null;
    metadata?: Record<string, string>;
  }): Promise<{ key: string; sizeBytes: number }>;
  getObject(key: string): Promise<ObjectStoreObject | null>;
  deleteObject(key: string): Promise<void>;
  getObjectMetadata(key: string): Promise<{ sizeBytes: number | null; contentType: string | null } | null>;
}

const DEFAULT_LOCAL_ROOT = join(process.cwd(), "uploads", "object-store");

function metaPath(filePath: string): string {
  return `${filePath}.meta.json`;
}

function normalizeBody(body: Buffer | string): Buffer {
  return Buffer.isBuffer(body) ? body : Buffer.from(body);
}

export class LocalObjectStore implements ObjectStore {
  constructor(private readonly root: string = DEFAULT_LOCAL_ROOT) {}

  async putObject(args: {
    key: string;
    body: Buffer | string;
    contentType?: string | null;
    metadata?: Record<string, string>;
  }): Promise<{ key: string; sizeBytes: number }> {
    const filePath = join(this.root, args.key);
    mkdirSync(dirname(filePath), { recursive: true });
    const body = normalizeBody(args.body);
    writeFileSync(filePath, body);
    writeFileSync(
      metaPath(filePath),
      JSON.stringify(
        {
          contentType: args.contentType ?? null,
          metadata: args.metadata ?? null,
        },
        null,
        2,
      ),
    );
    return { key: args.key, sizeBytes: body.length };
  }

  async getObject(key: string): Promise<ObjectStoreObject | null> {
    const filePath = join(this.root, key);
    if (!existsSync(filePath)) return null;
    const body = readFileSync(filePath);
    let contentType: string | null = null;
    let metadata: Record<string, string> | null = null;
    const metadataPath = metaPath(filePath);
    if (existsSync(metadataPath)) {
      try {
        const parsed = JSON.parse(readFileSync(metadataPath, "utf8")) as {
          contentType?: string | null;
          metadata?: Record<string, string> | null;
        };
        contentType = parsed.contentType ?? null;
        metadata = parsed.metadata ?? null;
      } catch {
        contentType = null;
        metadata = null;
      }
    }
    return { key, body, contentType, metadata };
  }

  async deleteObject(key: string): Promise<void> {
    const filePath = join(this.root, key);
    if (existsSync(filePath)) rmSync(filePath, { force: true });
    const metadataPath = metaPath(filePath);
    if (existsSync(metadataPath)) rmSync(metadataPath, { force: true });
  }

  async getObjectMetadata(key: string): Promise<{ sizeBytes: number | null; contentType: string | null } | null> {
    const filePath = join(this.root, key);
    if (!existsSync(filePath)) return null;
    const stats = statSync(filePath);
    const object = await this.getObject(key);
    return {
      sizeBytes: stats.size,
      contentType: object?.contentType ?? null,
    };
  }
}

class S3CompatibleObjectStore implements ObjectStore {
  private readonly bucket: string;
  private readonly client: S3Client;

  constructor() {
    this.bucket = process.env.OBJECT_STORE_BUCKET?.trim() ?? "";
    this.client = new S3Client({
      region: process.env.OBJECT_STORE_REGION?.trim() || "auto",
      endpoint: process.env.OBJECT_STORE_ENDPOINT?.trim() || undefined,
      forcePathStyle:
        process.env.OBJECT_STORE_FORCE_PATH_STYLE === "true" ||
        process.env.OBJECT_STORE_FORCE_PATH_STYLE === "1",
      credentials:
        process.env.OBJECT_STORE_ACCESS_KEY_ID && process.env.OBJECT_STORE_SECRET_ACCESS_KEY
          ? {
              accessKeyId: process.env.OBJECT_STORE_ACCESS_KEY_ID,
              secretAccessKey: process.env.OBJECT_STORE_SECRET_ACCESS_KEY,
            }
          : undefined,
    });
  }

  async putObject(args: {
    key: string;
    body: Buffer | string;
    contentType?: string | null;
    metadata?: Record<string, string>;
  }): Promise<{ key: string; sizeBytes: number }> {
    const body = normalizeBody(args.body);
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: args.key,
        Body: body,
        ContentType: args.contentType ?? undefined,
        Metadata: args.metadata,
      }),
    );
    return { key: args.key, sizeBytes: body.length };
  }

  async getObject(key: string): Promise<ObjectStoreObject | null> {
    try {
      const response = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: key,
        }),
      );
      const body = response.Body ? Buffer.from(await response.Body.transformToByteArray()) : Buffer.alloc(0);
      return {
        key,
        body,
        contentType: response.ContentType ?? null,
        metadata: response.Metadata ?? null,
      };
    } catch {
      return null;
    }
  }

  async deleteObject(key: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: key,
      }),
    );
  }

  async getObjectMetadata(key: string): Promise<{ sizeBytes: number | null; contentType: string | null } | null> {
    try {
      const response = await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucket,
          Key: key,
        }),
      );
      return {
        sizeBytes: typeof response.ContentLength === "number" ? response.ContentLength : null,
        contentType: response.ContentType ?? null,
      };
    } catch {
      return null;
    }
  }
}

let objectStore: ObjectStore | null = null;

function isS3Configured(): boolean {
  return Boolean(process.env.OBJECT_STORE_BUCKET?.trim());
}

export function getObjectStore(): ObjectStore {
  if (!objectStore) {
    objectStore = isS3Configured() ? new S3CompatibleObjectStore() : new LocalObjectStore();
  }
  return objectStore;
}

