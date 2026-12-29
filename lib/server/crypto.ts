import crypto from "crypto"

const CURRENT_KEY_VERSION = 1
const MIN_SECRET_LENGTH = 16
const GCM_IV_LENGTH = 12
const GCM_TAG_LENGTH = 16
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/

/**
 * Shifrlangan qiymatni hech bir kalit bilan ochib bo'lmadi (kalit almashgan yoki
 * ma'lumot buzilgan). Avval bu holatda ciphertext o'zi qaytarilardi va u keyin
 * tashqi API'larga bearer token sifatida yuborilardi.
 */
export class SecretDecryptionError extends Error {
  constructor(message = "Failed to decrypt secret with any configured key") {
    super(message)
    this.name = "SecretDecryptionError"
  }
}

function deriveKey(secret: string): Buffer {
  return crypto.createHash("sha256").update(secret).digest()
}

/**
 * Kanal sirlari uchun alohida kalit (`CHANNEL_ENCRYPTION_KEY`). Sozlanmagan bo'lsa,
 * orqaga moslik uchun SESSION_SECRET'dan olingan kalit ishlatiladi.
 */
function getChannelEncryptionKey(): Buffer | null {
  const secret = process.env.CHANNEL_ENCRYPTION_KEY
  if (!secret) return null
  if (secret.length < 32) {
    throw new Error("CHANNEL_ENCRYPTION_KEY must be at least 32 characters")
  }
  return deriveKey(secret)
}

function getSessionDerivedKey(version?: number): Buffer {
  const keyVersion = version ?? CURRENT_KEY_VERSION
  const envKey = keyVersion === 1
    ? "SESSION_SECRET"
    : `SESSION_SECRET_V${keyVersion}`

  const secret = process.env[envKey] || process.env.SESSION_SECRET
  if (!secret || secret.length < MIN_SECRET_LENGTH) {
    throw new Error(`${envKey} is required and must be at least ${MIN_SECRET_LENGTH} characters`)
  }
  return deriveKey(secret)
}

function getOldKeys(): Buffer[] {
  const keys: Buffer[] = []
  const oldSecret = process.env.SESSION_SECRET_OLD
  if (oldSecret && oldSecret.length >= MIN_SECRET_LENGTH) {
    keys.push(deriveKey(oldSecret))
  }
  return keys
}

function getEncryptionKey(): Buffer {
  return getChannelEncryptionKey() ?? getSessionDerivedKey()
}

function uniqueKeys(keys: Array<Buffer | null>): Buffer[] {
  const seen = new Set<string>()
  const result: Buffer[] = []
  for (const key of keys) {
    if (!key) continue
    const fingerprint = key.toString("hex")
    if (seen.has(fingerprint)) continue
    seen.add(fingerprint)
    result.push(key)
  }
  return result
}

function safeSessionDerivedKey(version?: number): Buffer | null {
  try {
    return getSessionDerivedKey(version)
  } catch {
    return null
  }
}

/** Ochish uchun sinab ko'riladigan kalitlar: dedicated kalit, versiya kaliti, SESSION_SECRET, eski kalit. */
function getDecryptionKeys(version?: number): Buffer[] {
  return uniqueKeys([
    getChannelEncryptionKey(),
    safeSessionDerivedKey(version),
    safeSessionDerivedKey(),
    ...getOldKeys(),
  ])
}

function isStrictBase64(value: string): boolean {
  return value.length > 0 && BASE64_PATTERN.test(value)
}

/** Qiymat haqiqatan ham `encryptSecret` formatidagi AES-GCM payload'mi (eski plaintext emas). */
function looksLikeGcmPayload(ivB64: string, tagB64: string, dataB64: string): boolean {
  if (!isStrictBase64(ivB64) || !isStrictBase64(tagB64) || !isStrictBase64(dataB64)) return false
  return (
    Buffer.from(ivB64, "base64").length === GCM_IV_LENGTH &&
    Buffer.from(tagB64, "base64").length === GCM_TAG_LENGTH
  )
}

function tryDecrypt(keys: Buffer[], ivB64: string, tagB64: string, dataB64: string): string | null {
  const iv = Buffer.from(ivB64, "base64")
  const tag = Buffer.from(tagB64, "base64")
  const encrypted = Buffer.from(dataB64, "base64")

  for (const key of keys) {
    try {
      const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv)
      decipher.setAuthTag(tag)
      const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()])
      return decrypted.toString("utf8")
    } catch {
      continue
    }
  }
  return null
}

export function encryptSecret(plaintext: string): string {
  if (!plaintext) return ""
  const key = getEncryptionKey()
  const iv = crypto.randomBytes(GCM_IV_LENGTH)
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv)
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()])
  const tag = cipher.getAuthTag()
  return `v${CURRENT_KEY_VERSION}:${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`
}

/**
 * Sirni ochadi. Qiymat shifrlangan formatda bo'lmasa (eski plaintext), o'zgarishsiz
 * qaytariladi. Shifrlangan formatda bo'lib, hech bir kalit bilan ochilmasa —
 * `SecretDecryptionError` tashlanadi (ciphertext hech qachon qaytarilmaydi).
 */
export function decryptSecret(payload: string): string {
  if (!payload) return ""

  const parts = payload.split(":")

  if (parts.length === 4 && parts[0]?.startsWith("v")) {
    const version = parseInt(parts[0].substring(1), 10)
    const [, ivB64, tagB64, dataB64] = parts
    if (!ivB64 || !tagB64 || !dataB64 || !looksLikeGcmPayload(ivB64, tagB64, dataB64)) {
      return payload
    }

    const decrypted = tryDecrypt(
      getDecryptionKeys(Number.isFinite(version) ? version : undefined),
      ivB64,
      tagB64,
      dataB64
    )
    if (decrypted === null) {
      throw new SecretDecryptionError()
    }
    return decrypted
  }

  if (parts.length === 3) {
    const [ivB64, tagB64, dataB64] = parts
    if (!ivB64 || !tagB64 || !dataB64 || !looksLikeGcmPayload(ivB64, tagB64, dataB64)) {
      return payload
    }

    const decrypted = tryDecrypt(getDecryptionKeys(), ivB64, tagB64, dataB64)
    if (decrypted === null) {
      throw new SecretDecryptionError()
    }
    return decrypted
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
