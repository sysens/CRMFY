import { createHmac } from "node:crypto"

import { describe, expect, it, vi } from "vitest"

import { getZernioInboxPlatform } from "@/lib/server/zernio-inbox-config"
import {
  resolveWebhookProvider,
  verifyZernioWebhookSignature,
} from "@/lib/server/zernio-webhook"
import { Provider } from "@/lib/shared/prisma-enums"

vi.mock("@/lib/server/db", () => ({
  prisma: {},
}))

describe("zernio webhook helpers", () => {
  it("verifies HMAC SHA-256 signatures", () => {
    const rawBody = JSON.stringify({ event: "message.received", id: "evt_1" })
    const secret = "test-secret"
    const signature = createHmac("sha256", secret).update(rawBody).digest("hex")

    expect(
      verifyZernioWebhookSignature({
        secret,
        rawBody,
        signature,
        legacySignature: null,
      })
    ).toBe(true)

    expect(
      verifyZernioWebhookSignature({
        secret,
        rawBody,
        signature: "bad-signature",
        legacySignature: null,
      })
    ).toBe(false)
  })

  it("resolves TikTok as a Zernio webhook provider", () => {
    expect(
      resolveWebhookProvider({
        account: { platform: "tiktok" },
        payloadPlatform: null,
      })
    ).toBe(Provider.tiktok)

    expect(getZernioInboxPlatform(Provider.tiktok)).toBe("tiktok")
  })
})
