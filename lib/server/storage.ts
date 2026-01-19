import { S3Client, PutObjectCommand, DeleteObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { logger } from "./logger";

let _s3Client: S3Client | null = null;

const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 1000;

async function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function withRetry<T>(fn: () => Promise<T>, operation: string): Promise<T> {
  let lastError: Error | null = null;
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error as Error;
        if (attempt < MAX_RETRIES) {
          const delay = RETRY_DELAY_MS * Math.pow(2, attempt - 1);
          logger.warn({ operation, attempt, maxRetries: MAX_RETRIES, delay }, `[Storage] ${operation} failed, retrying...`);
          await sleep(delay);
        }
    }
  }
  throw lastError;
}

function getS3Client() {
  if (_s3Client) return _s3Client;
  
  const R2_ACCOUNT_ID = process.env.R2_ACCOUNT_ID;
  const R2_ACCESS_KEY_ID = process.env.R2_ACCESS_KEY_ID;
  const R2_SECRET_ACCESS_KEY = process.env.R2_SECRET_ACCESS_KEY;

  _s3Client = new S3Client({
    region: "auto",
    endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: R2_ACCESS_KEY_ID || "",
      secretAccessKey: R2_SECRET_ACCESS_KEY || "",
    },
  });
  
  return _s3Client;
}

export async function uploadFile(
  file: Buffer | Uint8Array,
  key: string,
  contentType: string
) {
  if (!process.env.R2_BUCKET_NAME) throw new Error("R2_BUCKET_NAME is not defined");

  const command = new PutObjectCommand({
    Bucket: process.env.R2_BUCKET_NAME,
    Key: key,
    Body: file,
    ContentType: contentType,
  });

  await withRetry(() => getS3Client().send(command), 'uploadFile');
  
  const R2_PUBLIC_DOMAIN = process.env.R2_PUBLIC_DOMAIN;
  return R2_PUBLIC_DOMAIN 
    ? `${R2_PUBLIC_DOMAIN.replace(/\/$/, "")}/${key}`
    : key;
}

export async function deleteFile(key: string) {
  if (!process.env.R2_BUCKET_NAME) throw new Error("R2_BUCKET_NAME is not defined");

  const command = new DeleteObjectCommand({
    Bucket: process.env.R2_BUCKET_NAME,
    Key: key,
  });

  await withRetry(() => getS3Client().send(command), 'deleteFile');
}

export async function getPresignedUrl(key: string, expiresIn = 3600) {
  if (!process.env.R2_BUCKET_NAME) throw new Error("R2_BUCKET_NAME is not defined");

  const command = new GetObjectCommand({
    Bucket: process.env.R2_BUCKET_NAME,
    Key: key,
  });

  return await getSignedUrl(getS3Client(), command, { expiresIn });
}

export const uploadToR2 = uploadFile
