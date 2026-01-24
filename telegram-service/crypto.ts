import * as crypto from 'crypto'
import { logger } from './logger'

// Decrypt function (same as in main app)
export function decryptSecret(payload: string): string {
  if (!payload) return ""

  const secret = process.env.SESSION_SECRET
  if (!secret || secret.length < 16) {
    throw new Error("SESSION_SECRET is required and must be at least 16 characters")
  }
  const key = crypto.createHash("sha256").update(secret).digest()

  const parts = payload.split(":")

  // New format: v1:iv:tag:data
  if (parts.length === 4 && parts[0]?.startsWith("v")) {
    const [, ivB64, tagB64, dataB64] = parts
    if (!ivB64 || !tagB64 || !dataB64) return payload

    try {
      const iv = Buffer.from(ivB64, "base64")
      const tag = Buffer.from(tagB64, "base64")
      const encrypted = Buffer.from(dataB64, "base64")
      const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv)
      decipher.setAuthTag(tag)
      const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()])
      return decrypted.toString("utf8")
    } catch (err) {
      logger.error('Decryption failed:', err)
      return payload
    }
  }

  // Old format: iv:tag:data
  if (parts.length === 3) {
    const [ivB64, tagB64, dataB64] = parts
    if (!ivB64 || !tagB64 || !dataB64) return payload

    try {
      const iv = Buffer.from(ivB64, "base64")
      const tag = Buffer.from(tagB64, "base64")
      const encrypted = Buffer.from(dataB64, "base64")
      const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv)
      decipher.setAuthTag(tag)
      const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()])
      return decrypted.toString("utf8")
    } catch (err) {
      logger.error('Decryption failed:', err)
      return payload
    }
  }

  return payload
}
