import { randomUUID } from "crypto"

import { logger } from "./logger"
import { uploadFile } from "./storage"

const MIME_EXTENSION_MAP: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
  "video/x-msvideo": "avi",
  "audio/ogg": "ogg",
  "audio/opus": "opus",
  "audio/mpeg": "mp3",
  "audio/mp4": "m4a",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "application/pdf": "pdf",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
}

function sanitizeSegment(value: string, fallback = "file"): string {
  const normalized = value
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
  return normalized.length > 0 ? normalized.slice(0, 80) : fallback
}

function getExtensionFromFileName(fileName: string | null | undefined): string | null {
  if (!fileName) return null
  const trimmed = fileName.trim()
  if (!trimmed) return null
  const dotIndex = trimmed.lastIndexOf(".")
  if (dotIndex < 0 || dotIndex === trimmed.length - 1) return null
  const ext = trimmed.slice(dotIndex + 1).toLowerCase().replace(/[^a-z0-9]+/g, "")
  return ext || null
}

export function normalizeMimeType(
  contentType: string | null | undefined,
  fallback = "application/octet-stream"
): string {
  if (!contentType || typeof contentType !== "string") return fallback
  const normalized = contentType.split(";")[0]?.trim().toLowerCase()
  if (!normalized || !normalized.includes("/")) return fallback
  return normalized
}

export function extensionFromMimeType(mimeType: string | null | undefined): string {
  const normalized = normalizeMimeType(mimeType, "application/octet-stream")
  const mapped = MIME_EXTENSION_MAP[normalized]
  if (mapped) return mapped
  const subtype = normalized.split("/")[1] || "bin"
  const cleaned = subtype.replace(/[^a-z0-9]+/g, "")
  return cleaned || "bin"
}

interface BuildMediaKeyParams {
  workspaceId: string
  provider: string
  sourceId?: string | null
  fileName?: string | null
  mediaType?: string | null
  folder?: string
}

function buildMediaKey(params: BuildMediaKeyParams): string {
  const now = new Date()
  const yyyy = String(now.getUTCFullYear())
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0")
  const dd = String(now.getUTCDate()).padStart(2, "0")
  const provider = sanitizeSegment(params.provider, "unknown")
  const folder = sanitizeSegment(params.folder ?? "inbound", "inbound")
  const sourceId = sanitizeSegment(params.sourceId ?? randomUUID(), "media")

  const extFromName = getExtensionFromFileName(params.fileName)
  const ext = extFromName ?? extensionFromMimeType(params.mediaType)
  const baseName = sanitizeSegment(
    params.fileName ? params.fileName.replace(/\.[^/.]+$/, "") : sourceId,
    sourceId
  )

  return `${params.workspaceId}/${provider}/${folder}/${yyyy}/${mm}/${dd}/${baseName}-${sourceId}.${ext}`
}

export interface UploadMediaBufferParams {
  workspaceId: string
  provider: string
  buffer: Buffer | Uint8Array
  mediaType?: string | null
  sourceId?: string | null
  fileName?: string | null
  folder?: string
}

export interface UploadMediaResult {
  url: string
  mediaType: string
  key: string
}

export async function uploadMediaBufferToR2(params: UploadMediaBufferParams): Promise<UploadMediaResult> {
  const mediaType = normalizeMimeType(params.mediaType)
  const key = buildMediaKey({
    workspaceId: params.workspaceId,
    provider: params.provider,
    sourceId: params.sourceId,
    fileName: params.fileName,
    mediaType,
    folder: params.folder,
  })

  const binary = Buffer.isBuffer(params.buffer) ? params.buffer : Buffer.from(params.buffer)
  const url = await uploadFile(binary, key, mediaType)
  return { url, mediaType, key }
}

interface FetchRemoteMediaResult {
  buffer: Buffer
  mediaType: string
}

function toLogSafeUrl(input: string): string {
  try {
    const parsed = new URL(input)
    return `${parsed.origin}${parsed.pathname}`
  } catch {
    return "invalid-url"
  }
}

async function fetchRemoteMediaToBuffer(
  url: string,
  requestInit?: RequestInit,
  mediaTypeHint?: string | null
): Promise<FetchRemoteMediaResult> {
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), 25_000)

  try {
    const response = await fetch(url, {
      ...requestInit,
      signal: controller.signal,
    })
    if (!response.ok) {
      throw new Error(`Media fetch failed: ${response.status} ${response.statusText}`)
    }

    const arrayBuffer = await response.arrayBuffer()
    const mediaType = normalizeMimeType(response.headers.get("content-type"), normalizeMimeType(mediaTypeHint))
    return {
      buffer: Buffer.from(arrayBuffer),
      mediaType,
    }
  } finally {
    clearTimeout(timeoutId)
  }
}

export interface UploadRemoteMediaParams {
  workspaceId: string
  provider: string
  remoteUrl: string
  mediaTypeHint?: string | null
  sourceId?: string | null
  fileName?: string | null
  folder?: string
  requestInit?: RequestInit
}

export async function uploadRemoteMediaToR2(params: UploadRemoteMediaParams): Promise<UploadMediaResult | null> {
  if (!params.remoteUrl || typeof params.remoteUrl !== "string") return null
  try {
    const fetched = await fetchRemoteMediaToBuffer(
      params.remoteUrl,
      params.requestInit,
      params.mediaTypeHint
    )
    return await uploadMediaBufferToR2({
      workspaceId: params.workspaceId,
      provider: params.provider,
      buffer: fetched.buffer,
      mediaType: fetched.mediaType || params.mediaTypeHint,
      sourceId: params.sourceId,
      fileName: params.fileName,
      folder: params.folder,
    })
  } catch (error) {
    logger.warn(
      {
        err: error,
        provider: params.provider,
        workspaceId: params.workspaceId,
        remoteUrl: toLogSafeUrl(params.remoteUrl),
      },
      "[media-storage] remote media upload failed"
    )
    return null
  }
}
