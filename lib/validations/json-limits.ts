import { z } from "zod"

export const MAX_JSON_SIZE_BYTES = 64 * 1024
export const MAX_METADATA_SIZE_BYTES = 16 * 1024
export const MAX_CONFIG_SIZE_BYTES = 128 * 1024

function getJsonSize(obj: unknown): number {
  return new TextEncoder().encode(JSON.stringify(obj)).length
}

export function validateJsonSize(data: unknown, maxBytes: number): boolean {
  try {
    return getJsonSize(data) <= maxBytes
  } catch {
    return false
  }
}

export const jsonWithSizeLimit = (maxBytes: number = MAX_JSON_SIZE_BYTES) =>
  z.unknown().refine(
    (data) => validateJsonSize(data, maxBytes),
    { message: `JSON data exceeds maximum size of ${maxBytes} bytes` }
  )

export const metadataSchema = z
  .record(z.string(), z.unknown())
  .refine(
    (data) => validateJsonSize(data, MAX_METADATA_SIZE_BYTES),
    { message: `Metadata exceeds maximum size of ${MAX_METADATA_SIZE_BYTES / 1024}KB` }
  )
  .optional()

export const configSchema = z
  .record(z.string(), z.unknown())
  .refine(
    (data) => validateJsonSize(data, MAX_CONFIG_SIZE_BYTES),
    { message: `Config exceeds maximum size of ${MAX_CONFIG_SIZE_BYTES / 1024}KB` }
  )
  .optional()

export const payloadSchema = z
  .record(z.string(), z.unknown())
  .refine(
    (data) => validateJsonSize(data, MAX_JSON_SIZE_BYTES),
    { message: `Payload exceeds maximum size of ${MAX_JSON_SIZE_BYTES / 1024}KB` }
  )
  .optional()

export function truncateJson(obj: unknown, maxBytes: number): unknown {
  const str = JSON.stringify(obj)
  if (new TextEncoder().encode(str).length <= maxBytes) {
    return obj
  }

  if (typeof obj === "string") {
    const encoder = new TextEncoder()
    const decoder = new TextDecoder()
    const bytes = encoder.encode(obj)
    return decoder.decode(bytes.slice(0, maxBytes - 3)) + "..."
  }

  if (Array.isArray(obj)) {
    const result: unknown[] = []
    let currentSize = 2
    for (const item of obj) {
      const itemStr = JSON.stringify(item)
      const itemSize = new TextEncoder().encode(itemStr).length + 1
      if (currentSize + itemSize > maxBytes) break
      result.push(item)
      currentSize += itemSize
    }
    return result
  }

  if (typeof obj === "object" && obj !== null) {
    const result: Record<string, unknown> = {}
    let currentSize = 2
    for (const [key, value] of Object.entries(obj)) {
      const entryStr = JSON.stringify({ [key]: value })
      const entrySize = new TextEncoder().encode(entryStr).length
      if (currentSize + entrySize > maxBytes) break
      result[key] = value
      currentSize += entrySize
    }
    return result
  }

  return obj
}
