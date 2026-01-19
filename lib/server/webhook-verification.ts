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
  // TikTok signature is usually hex of hmac-sha256
  if (!signature) return false
  
  const hmac = crypto.createHmac("sha256", secret)
  const digest = hmac.update(payload).digest("hex")
  
  try {
    return crypto.timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(digest, "hex"))
  } catch (e) {
    return false
  }
}
