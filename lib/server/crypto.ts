import crypto from "crypto"

const CURRENT_KEY_VERSION = 1

function getKey(version?: number) {
  const keyVersion = version ?? CURRENT_KEY_VERSION
  const envKey = keyVersion === 1 
    ? "SESSION_SECRET" 
    : `SESSION_SECRET_V${keyVersion}`
  
  const secret = process.env[envKey] || process.env.SESSION_SECRET
  if (!secret || secret.length < 16) {
    throw new Error(`${envKey} is required and must be at least 16 characters`)
  }
  return crypto.createHash("sha256").update(secret).digest()
}

function getOldKeys(): Buffer[] {
  const keys: Buffer[] = []
  const oldSecret = process.env.SESSION_SECRET_OLD
  if (oldSecret && oldSecret.length >= 16) {
    keys.push(crypto.createHash("sha256").update(oldSecret).digest())
  }
  return keys
}

export function encryptSecret(plaintext: string): string {
  if (!plaintext) return ""
  const key = getKey()
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv)
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()])
  const tag = cipher.getAuthTag()
  return `v${CURRENT_KEY_VERSION}:${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`
}

export function decryptSecret(payload: string): string {
  if (!payload) return ""
  
  const parts = payload.split(":")
  
  if (parts.length === 4 && parts[0]?.startsWith("v")) {
    const version = parseInt(parts[0].substring(1), 10)
    const [, ivB64, tagB64, dataB64] = parts
    if (!ivB64 || !tagB64 || !dataB64) return payload
    
    try {
      const key = getKey(version)
      const iv = Buffer.from(ivB64, "base64")
      const tag = Buffer.from(tagB64, "base64")
      const encrypted = Buffer.from(dataB64, "base64")
      const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv)
      decipher.setAuthTag(tag)
      const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()])
      return decrypted.toString("utf8")
    } catch {
      return payload
    }
  }
  
  if (parts.length === 3) {
    const [ivB64, tagB64, dataB64] = parts
    if (!ivB64 || !tagB64 || !dataB64) return payload
    
    const keysToTry = [getKey(), ...getOldKeys()]
    
    for (const key of keysToTry) {
      try {
        const iv = Buffer.from(ivB64, "base64")
        const tag = Buffer.from(tagB64, "base64")
        const encrypted = Buffer.from(dataB64, "base64")
        const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv)
        decipher.setAuthTag(tag)
        const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()])
        return decrypted.toString("utf8")
      } catch {
        continue
      }
    }
    return payload
  }
  
  return payload
}

export function isEncrypted(value: string): boolean {
  if (!value) return false
  const parts = value.split(":")
  if (parts.length === 4 && parts[0]?.startsWith("v")) {
    return parts.slice(1).every(p => p.length > 0)
  }
  return parts.length === 3 && parts.every(p => p.length > 0)
}

export function ensureEncrypted(value: string): string {
  if (!value) return ""
  if (isEncrypted(value)) return value
  return encryptSecret(value)
}

export function ensureDecrypted(value: string): string {
  if (!value) return ""
  if (!isEncrypted(value)) return value
  return decryptSecret(value)
}
