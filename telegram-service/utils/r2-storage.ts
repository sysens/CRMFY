import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3'
import { Readable } from 'stream'
import { logger } from './logger'

let _r2Client: S3Client | null = null

/**
 * Get or create R2 client
 */
function getR2Client(): S3Client {
  if (_r2Client) return _r2Client

  const R2_ACCOUNT_ID = process.env.R2_ACCOUNT_ID
  const R2_ACCESS_KEY_ID = process.env.R2_ACCESS_KEY_ID
  const R2_SECRET_ACCESS_KEY = process.env.R2_SECRET_ACCESS_KEY

  if (!R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY) {
    throw new Error('R2 credentials not configured')
  }

  _r2Client = new S3Client({
    region: 'auto',
    // R2: keep the checksum behaviour the SDK had before it started adding CRC32 to every request
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: R2_ACCESS_KEY_ID,
      secretAccessKey: R2_SECRET_ACCESS_KEY,
    },
  })

  return _r2Client
}

/**
 * Upload buffer to R2 with retry logic
 */
export async function uploadToR2(
  key: string,
  buffer: Buffer,
  contentType: string,
  contentDisposition?: string,
  maxRetries = 3
): Promise<string> {
  const R2_BUCKET_NAME = process.env.R2_BUCKET_NAME
  const R2_PUBLIC_DOMAIN = process.env.R2_PUBLIC_DOMAIN

  if (!R2_BUCKET_NAME) {
    throw new Error('R2_BUCKET_NAME not configured')
  }

  let lastError: Error | null = null

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const command = new PutObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: key,
        Body: buffer,
        ContentType: contentType,
        ContentDisposition: contentDisposition,
        // A stored file never changes: the browser shows it again without asking. Not kept by the CDN,
        // so a deleted file is gone there at once.
        CacheControl: 'private, max-age=31536000, immutable',
      })

      await getR2Client().send(command)

      const url = R2_PUBLIC_DOMAIN
        ? `${R2_PUBLIC_DOMAIN.replace(/\/$/, '')}/${key.split('/').map(encodeURIComponent).join('/')}`
        : key

      logger.info(`Uploaded to R2: ${key} (${buffer.length} bytes)`)
      return url
    } catch (error) {
      lastError = error instanceof Error ? error : new Error('Unknown error')
      logger.warn(`R2 upload attempt ${attempt} failed:`, lastError.message)

      if (attempt < maxRetries) {
        const delay = attempt * 1000
        await new Promise((resolve) => setTimeout(resolve, delay))
      }
    }
  }

  throw lastError || new Error('R2 upload failed')
}

/**
 * Upload stream to R2 (for large files)
 */
export async function uploadStreamToR2(
  key: string,
  stream: Readable,
  contentType: string
): Promise<string> {
  const R2_BUCKET_NAME = process.env.R2_BUCKET_NAME
  const R2_PUBLIC_DOMAIN = process.env.R2_PUBLIC_DOMAIN

  if (!R2_BUCKET_NAME) {
    throw new Error('R2_BUCKET_NAME not configured')
  }

  const command = new PutObjectCommand({
    Bucket: R2_BUCKET_NAME,
    Key: key,
    Body: stream,
    ContentType: contentType,
  })

  await getR2Client().send(command)

  const url = R2_PUBLIC_DOMAIN
    ? `${R2_PUBLIC_DOMAIN.replace(/\/$/, '')}/${key}`
    : key

  logger.info(`Uploaded stream to R2: ${key}`)
  return url
}
