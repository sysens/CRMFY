import { createHash, timingSafeEqual } from "node:crypto"

/**
 * Constant-time secret comparison. Both sides are hashed to equal-length sha256 digests first,
 * so neither the content nor the length of the expected secret leaks through timing.
 */
export function secureCompareSecret(provided: string | null | undefined, expected: string | null | undefined): boolean {
  if (typeof provided !== "string" || typeof expected !== "string") return false
  if (provided.length === 0 || expected.length === 0) return false

  const providedDigest = createHash("sha256").update(provided, "utf8").digest()
  const expectedDigest = createHash("sha256").update(expected, "utf8").digest()
  return timingSafeEqual(providedDigest, expectedDigest)
}
