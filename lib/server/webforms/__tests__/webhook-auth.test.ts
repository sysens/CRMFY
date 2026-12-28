import { createHmac } from "node:crypto"

import { describe, expect, it } from "vitest"

import {
  computeWebformWebhookSignature,
  decryptWebformWebhookSecret,
  encryptWebformWebhookSecret,
  generateWebformWebhookSecret,
  normalizeSuccessRedirectUrl,
  parseWebhookDeliveryId,
  readRawBodyWithLimit,
  resolveSafeWebhookRedirect,
  resolveWebformWebhookAccessMode,
  verifyWebformWebhookRequest,
} from "@/lib/server/webforms/webhook-auth"

const SECRET = "test-webhook-secret-value"

function headers(values: Record<string, string>): Headers {
  return new Headers(values)
}

function sign(body: string, secret = SECRET): string {
  return `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`
}

describe("webform webhook auth helpers", () => {
  describe("verifyWebformWebhookRequest", () => {
    const body = JSON.stringify({ name: "Ali", phone: "+998901234567" })
    const rawBody = Buffer.from(body, "utf8")

    it("accepts a valid X-CRMFY-Signature computed over the raw body", () => {
      const result = verifyWebformWebhookRequest({
        headers: headers({ "X-CRMFY-Signature": sign(body) }),
        rawBody,
        secret: SECRET,
      })
      expect(result).toEqual({ ok: true, method: "signature" })
      expect(computeWebformWebhookSignature(SECRET, rawBody)).toBe(sign(body))
    })

    it("accepts an uppercase hex signature and prefix", () => {
      const signature = sign(body).replace("sha256=", "SHA256=").toUpperCase()
      const result = verifyWebformWebhookRequest({
        headers: headers({ "x-crmfy-signature": signature }),
        rawBody,
        secret: SECRET,
      })
      expect(result.ok).toBe(true)
    })

    it("rejects a signature made with another secret", () => {
      const result = verifyWebformWebhookRequest({
        headers: headers({ "x-crmfy-signature": sign(body, "other-secret") }),
        rawBody,
        secret: SECRET,
      })
      expect(result).toEqual({ ok: false, reason: "invalid_signature" })
    })

    it("rejects a signature computed over a different body (tampering)", () => {
      const result = verifyWebformWebhookRequest({
        headers: headers({ "x-crmfy-signature": sign(body) }),
        rawBody: Buffer.from(`${body} `, "utf8"),
        secret: SECRET,
      })
      expect(result).toEqual({ ok: false, reason: "invalid_signature" })
    })

    it("rejects malformed signatures without throwing", () => {
      for (const value of ["sha256=zz", "md5=abc", "sha256=", "abc"]) {
        const result = verifyWebformWebhookRequest({
          headers: headers({ "x-crmfy-signature": value }),
          rawBody,
          secret: SECRET,
        })
        expect(result.ok).toBe(false)
      }
    })

    it("reports missing credentials", () => {
      const result = verifyWebformWebhookRequest({ headers: headers({}), rawBody, secret: SECRET })
      expect(result).toEqual({ ok: false, reason: "missing_credentials" })
    })

    it("accepts a valid Bearer token and rejects an invalid one", () => {
      expect(
        verifyWebformWebhookRequest({
          headers: headers({ authorization: `Bearer ${SECRET}` }),
          rawBody,
          secret: SECRET,
        })
      ).toEqual({ ok: true, method: "bearer" })

      expect(
        verifyWebformWebhookRequest({
          headers: headers({ authorization: "Bearer wrong" }),
          rawBody,
          secret: SECRET,
        })
      ).toEqual({ ok: false, reason: "invalid_token" })
    })
  })

  describe("secret storage", () => {
    it("generates long random secrets and round-trips them through encryption", () => {
      const secret = generateWebformWebhookSecret()
      expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/)
      expect(generateWebformWebhookSecret()).not.toBe(secret)

      const stored = encryptWebformWebhookSecret(secret)
      expect(stored).not.toContain(secret)
      expect(decryptWebformWebhookSecret(stored)).toBe(secret)
    })

    it("treats legacy plaintext values and empty values safely", () => {
      expect(decryptWebformWebhookSecret("plain-legacy")).toBe("plain-legacy")
      expect(decryptWebformWebhookSecret(null)).toBeNull()
      expect(decryptWebformWebhookSecret("")).toBeNull()
    })
  })

  it("resolves the webhook access mode", () => {
    expect(resolveWebformWebhookAccessMode({ webhookEnabled: false, webhookSecret: "x" })).toBe("disabled")
    expect(resolveWebformWebhookAccessMode({ webhookEnabled: true, webhookSecret: null })).toBe("legacy")
    expect(resolveWebformWebhookAccessMode({ webhookEnabled: true, webhookSecret: "x" })).toBe("secret")
  })

  describe("resolveSafeWebhookRedirect", () => {
    const configured = "https://shop.example.uz/rahmat"

    it("allows the configured URL and same-origin paths", () => {
      expect(resolveSafeWebhookRedirect(configured, configured)).toBe(configured)
      expect(resolveSafeWebhookRedirect("https://shop.example.uz/boshqa?x=1", configured)).toBe(
        "https://shop.example.uz/boshqa?x=1"
      )
    })

    it("blocks open redirects to other origins, schemes and credentials", () => {
      const blocked = [
        "https://evil.example.com/phish",
        "http://shop.example.uz/rahmat",
        "https://shop.example.uz.evil.com/",
        "//evil.example.com",
        "/relative",
        "javascript:alert(1)",
        "https://user:pass@shop.example.uz/",
      ]
      for (const value of blocked) {
        expect(resolveSafeWebhookRedirect(value, configured)).toBeNull()
      }
    })

    it("never redirects when no success URL is configured", () => {
      expect(resolveSafeWebhookRedirect("https://shop.example.uz/rahmat", null)).toBeNull()
      expect(resolveSafeWebhookRedirect(null, configured)).toBeNull()
    })
  })

  it("normalizes admin-provided success redirect URLs", () => {
    expect(normalizeSuccessRedirectUrl(" https://example.uz/rahmat ")).toBe("https://example.uz/rahmat")
    expect(normalizeSuccessRedirectUrl("")).toBeNull()
    expect(normalizeSuccessRedirectUrl(null)).toBeNull()
    expect(normalizeSuccessRedirectUrl("javascript:alert(1)")).toBeUndefined()
    expect(normalizeSuccessRedirectUrl("not a url")).toBeUndefined()
  })

  it("validates the idempotency header", () => {
    expect(parseWebhookDeliveryId(null)).toBeNull()
    expect(parseWebhookDeliveryId("  ")).toBeNull()
    expect(parseWebhookDeliveryId(" order-1 ")).toBe("order-1")
    expect(parseWebhookDeliveryId("a".repeat(201))).toBeUndefined()
    expect(parseWebhookDeliveryId("has space")).toBeUndefined()
  })

  describe("readRawBodyWithLimit", () => {
    it("returns the exact raw bytes", async () => {
      const req = new Request("http://localhost/webhook", { method: "POST", body: "a=1&b=2" })
      const result = await readRawBodyWithLimit(req, 1024)
      expect(result.ok).toBe(true)
      if (result.ok) expect(result.body.toString("utf8")).toBe("a=1&b=2")
    })

    it("rejects bodies over the byte limit", async () => {
      const req = new Request("http://localhost/webhook", { method: "POST", body: "x".repeat(2048) })
      const result = await readRawBodyWithLimit(req, 1024)
      expect(result).toEqual({ ok: false, reason: "too_large" })
    })
  })
})
