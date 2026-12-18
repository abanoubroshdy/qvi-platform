import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { r2Endpoint, resolveR2DownloadConfig } from "@/lib/qv1-download";
import {
  type R2TelemetryConfig,
  resolveR2TelemetryConfig,
  r2Endpoint as telemetryR2Endpoint,
} from "@/lib/neyora/telemetry/r2-config";

/** Avoid empty-body CRC32 checksum query params on presigned PutObject URLs (AWS SDK v3 default). */
function newTelemetryS3Client(
  config: Pick<R2TelemetryConfig, "accountId" | "accessKeyId" | "secretAccessKey">,
): S3Client {
  return new S3Client({
    region: "auto",
    endpoint: telemetryR2Endpoint(config.accountId),
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
    requestChecksumCalculation: "WHEN_REQUIRED",
  });
}

export const LICENSE_DOWNLOAD_PRESIGN_SECONDS = 60 * 60;
/** Incremental model blob downloads (Range support). */
export const NEYORA_BLOB_PRESIGN_SECONDS = 30 * 60;

export type PresignR2PutInput = {
  objectKey: string;
  contentType: string;
  contentLength: number;
  expiresInSeconds?: number;
  env?: Record<string, string | undefined>;
};

export async function presignR2GetUrl(
  objectKey: string,
  expiresInSeconds = LICENSE_DOWNLOAD_PRESIGN_SECONDS,
  env: Record<string, string | undefined> = process.env as Record<string, string | undefined>,
  responseContentDisposition?: string,
): Promise<string | null> {
  const config = resolveR2DownloadConfig(env);
  if (!config) return null;

  const client = new S3Client({
    region: "auto",
    endpoint: r2Endpoint(config.accountId),
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });

  const command = new GetObjectCommand({
    Bucket: config.bucket,
    Key: objectKey,
    ...(responseContentDisposition
      ? { ResponseContentDisposition: responseContentDisposition }
      : {}),
  });

  return getSignedUrl(client, command, { expiresIn: expiresInSeconds });
}

export const TELEMETRY_DOWNLOAD_PRESIGN_SECONDS = 10 * 60;

export async function presignR2TelemetryGetUrl(
  objectKey: string,
  expiresInSeconds = TELEMETRY_DOWNLOAD_PRESIGN_SECONDS,
  env: Record<string, string | undefined> = process.env as Record<string, string | undefined>,
  responseContentDisposition?: string,
): Promise<string | null> {
  const config = resolveR2TelemetryConfig(env);
  if (!config) return null;

  const client = new S3Client({
    region: "auto",
    endpoint: telemetryR2Endpoint(config.accountId),
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });

  const command = new GetObjectCommand({
    Bucket: config.bucket,
    Key: objectKey,
    ...(responseContentDisposition
      ? { ResponseContentDisposition: responseContentDisposition }
      : {}),
  });

  return getSignedUrl(client, command, { expiresIn: expiresInSeconds });
}

export async function presignR2PutUrl(
  input: PresignR2PutInput,
): Promise<string | null> {
  const env = input.env ?? (process.env as Record<string, string | undefined>);
  const config = resolveR2TelemetryConfig(env);
  if (!config) return null;

  const expiresInSeconds = input.expiresInSeconds ?? 10 * 60;
  const client = newTelemetryS3Client(config);

  const command = new PutObjectCommand({
    Bucket: config.bucket,
    Key: input.objectKey,
    ContentType: input.contentType,
    ContentLength: input.contentLength,
  });

  return getSignedUrl(client, command, {
    expiresIn: expiresInSeconds,
    unhoistableHeaders: new Set(["content-length"]),
  });
}

export function createR2TelemetryClient(
  env: Record<string, string | undefined> = process.env as Record<string, string | undefined>,
): { client: S3Client; bucket: string } | null {
  const config = resolveR2TelemetryConfig(env);
  if (!config) return null;
  const client = newTelemetryS3Client(config);
  return { client, bucket: config.bucket };
}

export async function putR2TelemetryObject(input: {
  objectKey: string;
  body: Uint8Array | Buffer | string;
  contentType: string;
  env?: Record<string, string | undefined>;
}): Promise<void> {
  const resolved = createR2TelemetryClient(input.env);
  if (!resolved) throw new Error("R2 telemetry is not configured.");
  await resolved.client.send(
    new PutObjectCommand({
      Bucket: resolved.bucket,
      Key: input.objectKey,
      Body: input.body,
      ContentType: input.contentType,
    }),
  );
}

function isR2ObjectNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { name?: string; Code?: string; $metadata?: { httpStatusCode?: number } };
  return (
    e.name === "NoSuchKey" ||
    e.name === "NotFound" ||
    e.Code === "NoSuchKey" ||
    e.Code === "NotFound" ||
    e.$metadata?.httpStatusCode === 404
  );
}

export async function getR2TelemetryObjectBytes(
  objectKey: string,
  env: Record<string, string | undefined> = process.env as Record<string, string | undefined>,
): Promise<Uint8Array | null> {
  const resolved = createR2TelemetryClient(env);
  if (!resolved) throw new Error("R2 telemetry is not configured.");
  try {
    const out = await resolved.client.send(
      new GetObjectCommand({ Bucket: resolved.bucket, Key: objectKey }),
    );
    if (!out.Body) return null;
    return new Uint8Array(await out.Body.transformToByteArray());
  } catch (err) {
    if (isR2ObjectNotFoundError(err)) return null;
    throw err;
  }
}

export async function deleteR2TelemetryObject(
  objectKey: string,
  env: Record<string, string | undefined> = process.env as Record<string, string | undefined>,
): Promise<boolean> {
  const resolved = createR2TelemetryClient(env);
  if (!resolved) return false;
  await resolved.client.send(
    new DeleteObjectCommand({
      Bucket: resolved.bucket,
      Key: objectKey,
    }),
  );
  return true;
}

export async function deleteR2TelemetryPrefix(
  prefix: string,
  env: Record<string, string | undefined> = process.env as Record<string, string | undefined>,
): Promise<number> {
  const resolved = createR2TelemetryClient(env);
  if (!resolved) return 0;
  let deleted = 0;
  let token: string | undefined;
  do {
    const list = await resolved.client.send(
      new ListObjectsV2Command({
        Bucket: resolved.bucket,
        Prefix: prefix,
        ContinuationToken: token,
        MaxKeys: 1000,
      }),
    );
    const keys = (list.Contents ?? []).map((o) => o.Key).filter((k): k is string => Boolean(k));
    if (keys.length > 0) {
      await resolved.client.send(
        new DeleteObjectsCommand({
          Bucket: resolved.bucket,
          Delete: { Objects: keys.map((Key) => ({ Key })) },
        }),
      );
      deleted += keys.length;
    }
    token = list.IsTruncated ? list.NextContinuationToken : undefined;
  } while (token);
  return deleted;
}

export async function getR2DownloadObjectBytes(
  objectKey: string,
  env: Record<string, string | undefined> = process.env as Record<string, string | undefined>,
): Promise<Uint8Array | null> {
  const config = resolveR2DownloadConfig(env);
  if (!config) return null;
  const client = new S3Client({
    region: "auto",
    endpoint: r2Endpoint(config.accountId),
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });
  const out = await client.send(
    new GetObjectCommand({ Bucket: config.bucket, Key: objectKey }),
  );
  if (!out.Body) return null;
  return new Uint8Array(await out.Body.transformToByteArray());
}

export function artifactDownloadFilename(storagePath: string): string {
  const trimmed = storagePath.trim();
  if (!trimmed) return "download";
  const parts = trimmed.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? "download";
}