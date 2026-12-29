import crypto from "crypto"

const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/i

export function verifyMetaSignature(payload: string, signature: string, secret: string): boolean {
  if (!signature) return false

  const [algo, sig] = signature.split("=")
  if (algo !== "sha256" || !sig) return false
  // Buffer.from(hex) noto'g'ri belgida jimgina kesib qo'yadi — formatni qat'iy tekshiramiz.
  if (!SHA256_HEX_PATTERN.test(sig)) return false

  const hmac = crypto.createHmac("sha256", secret)
  const digest = hmac.update(payload).digest()

  try {
    return crypto.timingSafeEqual(Buffer.from(sig, "hex"), digest)
  } catch {
    return false
  }
}

/**
 * Meta `hub.verify_token` handshake uchun constant-time taqqoslash.
 * Ikkala tomonning sha256 digest'lari taqqoslanadi — uzunlik farqi ham
 * timing orqali sizib chiqmaydi.
 */
export function verifyWebhookVerifyToken(
  provided: string | null | undefined,
  expected: string | null | undefined
): boolean {
  if (!provided || !expected) return false
  const providedDigest = crypto.createHash("sha256").update(provided, "utf8").digest()
  const expectedDigest = crypto.createHash("sha256").update(expected, "utf8").digest()
  return crypto.timingSafeEqual(providedDigest, expectedDigest)
}

export function verifyTikTokSignature(payload: string, signature: string, secret: string): boolean {
  if (!signature) return false

  const normalized = signature.trim()

  // Official TikTok format:
  // TikTok-Signature: "t=1633174587,s=<hex_signature>"
  if (normalized.includes("t=") && normalized.includes("s=")) {
    const parts = normalized.split(",").map((part) => part.trim())
    const timestamp = parts.find((part) => part.startsWith("t="))?.slice(2)
    const remoteSignature = parts.find((part) => part.startsWith("s="))?.slice(2)

    if (!timestamp || !remoteSignature) return false

    // Replay hujumini kamaytirish: timestamp juda eski bo'lmasin
    const unixTs = Number(timestamp)
    if (!Number.isFinite(unixTs)) return false
    const now = Math.floor(Date.now() / 1000)
    if (Math.abs(now - unixTs) > 300) return false

    const signedPayload = `${timestamp}.${payload}`
    const localSignature = crypto
      .createHmac("sha256", secret)
      .update(signedPayload)
      .digest("hex")

    try {
      return crypto.timingSafeEqual(
        Buffer.from(remoteSignature, "hex"),
        Buffer.from(localSignature, "hex")
      )
    } catch {
      return false
    }
  }

  // Backward-compatible fallback: raw hex signature only
  const digest = crypto.createHmac("sha256", secret).update(payload).digest("hex")
  try {
    return crypto.timingSafeEqual(Buffer.from(normalized, "hex"), Buffer.from(digest, "hex"))
  } catch {
    return false
  }
}
