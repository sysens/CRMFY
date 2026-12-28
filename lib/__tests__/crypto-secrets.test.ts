import { afterEach, describe, expect, it, vi } from "vitest"

import { decryptSecret, encryptSecret, SecretDecryptionError } from "@/lib/server/crypto"

const SESSION_SECRET = "session-secret-for-tests-0123456789"
const CHANNEL_KEY = "channel-encryption-key-for-tests-0123456789"

describe("channel secret encryption", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it("round-trips with the SESSION_SECRET-derived key (backward compatible)", () => {
    vi.stubEnv("SESSION_SECRET", SESSION_SECRET)
    vi.stubEnv("CHANNEL_ENCRYPTION_KEY", "")

    const encrypted = encryptSecret("token-123")
    expect(encrypted.startsWith("v1:")).toBe(true)
    expect(decryptSecret(encrypted)).toBe("token-123")
  })

  it("encrypts with CHANNEL_ENCRYPTION_KEY and still decrypts legacy SESSION_SECRET payloads", () => {
    vi.stubEnv("SESSION_SECRET", SESSION_SECRET)
    vi.stubEnv("CHANNEL_ENCRYPTION_KEY", "")
    const legacy = encryptSecret("legacy-token")

    vi.stubEnv("CHANNEL_ENCRYPTION_KEY", CHANNEL_KEY)
    const modern = encryptSecret("modern-token")

    expect(decryptSecret(legacy)).toBe("legacy-token")
    expect(decryptSecret(modern)).toBe("modern-token")

    // Dedicated kalitsiz yangi payload ochilmaydi — ciphertext qaytarilmaydi.
    vi.stubEnv("CHANNEL_ENCRYPTION_KEY", "")
    expect(() => decryptSecret(modern)).toThrow(SecretDecryptionError)
  })

  it("throws instead of returning ciphertext when no key matches", () => {
    vi.stubEnv("SESSION_SECRET", SESSION_SECRET)
    vi.stubEnv("CHANNEL_ENCRYPTION_KEY", "")
    const encrypted = encryptSecret("token-abc")

    vi.stubEnv("SESSION_SECRET", "a-completely-different-session-secret")
    expect(() => decryptSecret(encrypted)).toThrow(SecretDecryptionError)
  })

  it("passes through legacy plaintext values unchanged", () => {
    vi.stubEnv("SESSION_SECRET", SESSION_SECRET)
    expect(decryptSecret("plain-api-key")).toBe("plain-api-key")
    expect(decryptSecret('{"user":"a","pass":"b"}')).toBe('{"user":"a","pass":"b"}')
  })
})
