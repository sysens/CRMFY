import { S3Client, PutObjectCommand, DeleteObjectCommand, GetObjectCommand, type GetObjectCommandOutput, type S3ServiceException } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { randomBytes } from "crypto";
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
      // 4xx javob qayta so'ralganda ham o'zgarmaydi; 408 va 429 esa vaqtinchalik
      const status = (error as Partial<S3ServiceException>).$metadata?.httpStatusCode ?? 0;
      if (status >= 400 && status < 500 && status !== 408 && status !== 429) break;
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
    // R2: keep the checksum behaviour the SDK had before it started adding CRC32 to every request
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: R2_ACCESS_KEY_ID || "",
      secretAccessKey: R2_SECRET_ACCESS_KEY || "",
    },
  });
  
  return _s3Client;
}

export function getPublicFileUrl(key: string): string {
  const R2_PUBLIC_DOMAIN = process.env.R2_PUBLIC_DOMAIN;
  return R2_PUBLIC_DOMAIN
    ? `${R2_PUBLIC_DOMAIN.replace(/\/$/, "")}/${key}`
    : key;
}

export function normalizePublicFileUrl(urlOrKey: string | null | undefined): string | null {
  const normalized = urlOrKey?.trim()
  if (!normalized) {
    return null
  }

  const publicDomain = process.env.R2_PUBLIC_DOMAIN?.replace(/\/$/, "")
  if (!publicDomain) {
    return normalized
  }

  if (!normalized.includes("://")) {
    return `${publicDomain}/${normalized.replace(/^\/+/, "")}`
  }

  try {
    const parsed = new URL(normalized)
    if (parsed.origin === publicDomain) {
      return normalized
    }

    if (parsed.hostname.endsWith(".r2.dev")) {
      return `${publicDomain}${parsed.pathname}`
    }

    return normalized
  } catch {
    return normalized
  }
}

export function resolveStoredObjectKey(urlOrKey: string): string {
  const normalized = urlOrKey.trim()
  if (!normalized) {
    throw new Error("Storage key is required")
  }

  const publicDomain = process.env.R2_PUBLIC_DOMAIN?.replace(/\/$/, "")
  if (publicDomain && normalized.startsWith(publicDomain)) {
    return normalized.slice(publicDomain.length + 1)
  }

  try {
    const parsedUrl = new URL(normalized)
    return parsedUrl.pathname.replace(/^\/+/, "")
  } catch {
    return normalized
  }
}

/** Kalit joriy workspace'ga tegishlimi: server fayllarni o'z huquqi bilan o'qiydi, tekshiruvsiz begona fayl ochiladi */
export function canReadStorageKey(key: string, workspaceId: string): boolean {
  const normalizedKey = key.replace(/^\/+/, "")
  // Defense-in-depth: ba'zi S3-mos storage'lar yo'lni normallashtiradi — `..`, backslash
  // va boshqarish belgilari bo'lgan kalitlarni umuman qabul qilmaymiz.
  if (
    normalizedKey.split("/").some((segment) => segment === ".." || segment === ".") ||
    normalizedKey.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(normalizedKey)
  ) {
    return false
  }
  return (
    normalizedKey.startsWith(`uploads/${workspaceId}/`) ||
    normalizedKey.startsWith(`avatars/${workspaceId}/`) ||
    normalizedKey.startsWith(`${workspaceId}/`) ||
    normalizedKey.startsWith(`email/${workspaceId}/`) ||
    normalizedKey.startsWith(`sip-recordings/${workspaceId}/`) ||
    normalizedKey.startsWith(`utel-recordings/${workspaceId}/`) ||
    normalizedKey.startsWith(`telegram-recordings/${workspaceId}/`) ||
    normalizedKey.startsWith("uploads/public/")
  )
}

type StorageResponseBody = NonNullable<GetObjectCommandOutput["Body"]>

async function readResponseBodyToBuffer(body: StorageResponseBody): Promise<Buffer> {
  if (typeof body.transformToByteArray === "function") {
    return Buffer.from(await body.transformToByteArray())
  }

  if (typeof body.transformToWebStream === "function") {
    const reader = body.transformToWebStream().getReader()
    const chunks: Uint8Array[] = []

    while (true) {
      const chunk = await reader.read()
      if (chunk.done) {
        break
      }
      chunks.push(chunk.value)
    }

    return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)))
  }

  throw new Error("Unsupported storage response body")
}

async function getStoredObject(key: string, operation: string, range?: string | null) {
  if (!process.env.R2_BUCKET_NAME) {
    throw new Error("R2_BUCKET_NAME is not defined")
  }

  const command = new GetObjectCommand({
    Bucket: process.env.R2_BUCKET_NAME,
    Key: key,
    ...(range ? { Range: range } : {}),
  })

  const { Body, ...head } = await withRetry(() => getS3Client().send(command), operation)
  if (!Body) {
    throw new Error(`Stored file not found: ${key}`)
  }

  return { ...head, Body }
}

export async function downloadFile(urlOrKey: string): Promise<Buffer> {
  const { Body } = await getStoredObject(resolveStoredObjectKey(urlOrKey), "downloadFile")
  return readResponseBodyToBuffer(Body)
}

/** Faylni xotiraga yig'masdan uzatadi; `range` video va ovoz pleyeriga kerakli qismini beradi */
export async function openStoredFile(key: string, range?: string | null) {
  const { Body, ContentType, ContentLength, ContentRange, ContentDisposition } =
    await getStoredObject(key, "openStoredFile", range)
  return {
    body: Body.transformToWebStream(),
    contentType: ContentType,
    contentLength: ContentLength,
    contentRange: ContentRange,
    contentDisposition: ContentDisposition,
  }
}

export interface UploadFileOptions {
  /** Asl fayl nomi — object key'da emas, Content-Disposition va metadata'da saqlanadi. */
  originalFileName?: string
  dispositionType?: "inline" | "attachment"
}

function toAsciiFallbackFileName(fileName: string): string {
  const fallback = fileName
    .replace(/[^\x20-\x7E]/g, "_")
    .replace(/["\\]/g, "_")
    .trim()
  return fallback || "file"
}

export function buildContentDisposition(
  fileName: string,
  dispositionType: "inline" | "attachment" = "inline"
): string {
  // toWellFormed: 255-belgida ikkiga bo'lingan emoji encodeURIComponent'ni yiqitmasin
  const safeName = fileName.replace(/[\r\n]/g, " ").slice(0, 255).toWellFormed()
  const encodedName = encodeURIComponent(safeName).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`
  )
  return `${dispositionType}; filename="${toAsciiFallbackFileName(safeName)}"; filename*=UTF-8''${encodedName}`
}

/**
 * Taxmin qilib bo'lmaydigan (128-bit tasodifiy) object key segmenti — public R2 URL'larini
 * (pasport, shartnoma va h.k.) sanab chiqib bo'lmasligi uchun.
 */
export function generateUnguessableStorageSegment(): string {
  return randomBytes(16).toString("hex")
}

export async function uploadFile(
  file: Buffer | Uint8Array,
  key: string,
  contentType: string,
  options: UploadFileOptions = {}
) {
  if (!process.env.R2_BUCKET_NAME) throw new Error("R2_BUCKET_NAME is not defined");

  const originalFileName = options.originalFileName?.trim()
  const command = new PutObjectCommand({
    Bucket: process.env.R2_BUCKET_NAME,
    Key: key,
    Body: file,
    ContentType: contentType,
    ...(originalFileName
      ? {
          ContentDisposition: buildContentDisposition(originalFileName, options.dispositionType),
          // S3 metadata faqat ASCII qabul qiladi — URL-encode qilinadi.
          Metadata: { "original-filename": encodeURIComponent(originalFileName).slice(0, 1024) },
        }
      : {}),
  });

  await withRetry(() => getS3Client().send(command), 'uploadFile');

  return getPublicFileUrl(key);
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
