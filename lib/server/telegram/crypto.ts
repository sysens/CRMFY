import crypto from "crypto"
import { decryptSecret } from "@/lib/server/crypto"

const ALGORITHM = "aes-256-gcm"
const IV_LENGTH = 16

function getTelegramKey(): Buffer {
  const key = process.env.TELEGRAM_ENCRYPTION_KEY
  if (!key) {
    throw new Error("TELEGRAM_ENCRYPTION_KEY is required")
  }
  if (!/^[0-9a-f]{64}$/i.test(key)) {
    throw new Error("TELEGRAM_ENCRYPTION_KEY must be 64 hex characters (32 bytes)")
  }
  return Buffer.from(key, "hex")
}

export function encryptTelegramSession(plaintext: string): string {
  const key = getTelegramKey()
  const iv = crypto.randomBytes(IV_LENGTH)
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv)
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()])
  const authTag = cipher.getAuthTag()
  return `${iv.toString("hex")}:${authTag.toString("hex")}:${encrypted.toString("hex")}`
}

export function decryptTelegramSession(payload: string): string {
  if (!payload) return ""
  const parts = payload.split(":")
  if (parts.length !== 3) {
    return decryptSecret(payload)
  }

  try {
    const [ivHex, authTagHex, encryptedHex] = parts
    const key = getTelegramKey()
    const iv = Buffer.from(ivHex, "hex")
    const authTag = Buffer.from(authTagHex, "hex")
    const encrypted = Buffer.from(encryptedHex, "hex")
    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv)
    decipher.setAuthTag(authTag)
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()])
    return decrypted.toString("utf8")
  } catch {
    return decryptSecret(payload)
  }
}
