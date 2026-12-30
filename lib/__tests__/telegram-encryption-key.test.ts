import { afterEach, describe, expect, it, vi } from "vitest"

import { decryptTelegramSession, encryptTelegramSession } from "@/lib/server/telegram/crypto"
import { decrypt, encrypt } from "../../telegram-service/utils/crypto"

afterEach(() => vi.unstubAllEnvs())

describe("TELEGRAM_ENCRYPTION_KEY", () => {
  it.each([
    { name: "CRM", encryptText: encryptTelegramSession },
    { name: "telegram-service", encryptText: encrypt },
  ])("$name: a key of the right length that is not hex is refused with a clear reason", ({ encryptText }) => {
    vi.stubEnv("TELEGRAM_ENCRYPTION_KEY", "z".repeat(64))
    expect(() => encryptText("session")).toThrow("64 hex")
  })

  it("lets both sides read each other's sessions", () => {
    vi.stubEnv("TELEGRAM_ENCRYPTION_KEY", "aB".repeat(32))
    expect(decrypt(encryptTelegramSession("session"))).toBe("session")
    expect(decryptTelegramSession(encrypt("session"))).toBe("session")
  })
})
