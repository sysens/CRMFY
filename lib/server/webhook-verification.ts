import crypto from "crypto"

export function verifyMetaSignature(payload: string, signature: string, secret: string): boolean {
  if (!signature) return false
  
  const [algo, sig] = signature.split("=")
  if (algo !== "sha256" || !sig) return false

  const hmac = crypto.createHmac("sha256", secret)
  const digest = hmac.update(payload).digest("hex")
  
  try {
    return crypto.timingSafeEqual(Buffer.from(sig, "hex"), Buffer.from(digest, "hex"))
  } catch (e) {
    return false
  }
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
