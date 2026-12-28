import "server-only";
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { isSafeStorageKey } from "./validation";

let cachedClient: S3Client | null = null;

function getS3Config() {
  const endpoint = process.env.S3_ENDPOINT?.trim();
  const region = process.env.S3_REGION?.trim();
  const accessKeyId = process.env.S3_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY?.trim();
  const bucket = process.env.S3_BUCKET?.trim();

  if (!endpoint || !region || !accessKeyId || !secretAccessKey || !bucket) {
    throw new Error(
      "Missing S3 env vars (S3_ENDPOINT, S3_REGION, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_BUCKET).",
    );
  }
  return { endpoint, region, accessKeyId, secretAccessKey, bucket };
}

function getS3Client(): { client: S3Client; bucket: string } {
  const cfg = getS3Config();
  if (!cachedClient) {
    cachedClient = new S3Client({
      endpoint: cfg.endpoint,
      region: cfg.region,
      forcePathStyle: true,
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
      credentials: {
        accessKeyId: cfg.accessKeyId,
        secretAccessKey: cfg.secretAccessKey,
      },
    });
  }
  return { client: cachedClient, bucket: cfg.bucket };
}

export async function createSignedUploadUrl(
  storagePath: string,
  expiresSec = 600,
): Promise<string> {
  if (!isSafeStorageKey(storagePath)) throw new Error("Invalid storage path.");
  const { client, bucket } = getS3Client();
  const cmd = new PutObjectCommand({ Bucket: bucket, Key: storagePath });
  return getSignedUrl(client, cmd, { expiresIn: expiresSec });
}

export async function createSignedDownloadUrl(
  storagePath: string,
  expiresSec = 300,
  attachmentFilename?: string,
): Promise<string> {
  if (!isSafeStorageKey(storagePath)) throw new Error("Invalid storage path.");
  const { client, bucket } = getS3Client();
  const safeDisp = attachmentFilename
    ? `attachment; filename="${attachmentFilename.replace(/[^a-zA-Z0-9._-]/g, "_")}"`
    : undefined;
  const cmd = new GetObjectCommand({
    Bucket: bucket,
    Key: storagePath,
    ResponseContentDisposition: safeDisp,
  });
  return getSignedUrl(client, cmd, { expiresIn: expiresSec });
}

export async function headStorageObjectSize(
  storagePath: string,
): Promise<number | null> {
  if (!isSafeStorageKey(storagePath)) return null;
  const { client, bucket } = getS3Client();
  try {
    const res = await client.send(
      new HeadObjectCommand({ Bucket: bucket, Key: storagePath }),
    );
    return typeof res.ContentLength === "number" ? res.ContentLength : null;
  } catch (err) {
    const e = err as { name?: string; $metadata?: { httpStatusCode?: number } };
    if (
      e.name === "NotFound" ||
      e.name === "NoSuchKey" ||
      e.$metadata?.httpStatusCode === 404
    ) {
      return null;
    }
    throw err;
  }
}

export async function deleteStorageObjects(paths: string[]): Promise<void> {
  const valid = paths.filter(isSafeStorageKey);
  if (valid.length === 0) return;
  const { client, bucket } = getS3Client();
  await client.send(
    new DeleteObjectsCommand({
      Bucket: bucket,
      Delete: {
        Objects: valid.map((Key) => ({ Key })),
        Quiet: true,
      },
    }),
  );
}
