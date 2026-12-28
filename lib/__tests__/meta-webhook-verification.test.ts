import { createHmac } from "node:crypto"

import { describe, expect, it } from "vitest"

import { verifyMetaSignature, verifyWebhookVerifyToken } from "@/lib/server/webhook-verification"

describe("verifyWebhookVerifyToken", () => {
  it("accepts only an exact match", () => {
    expect(verifyWebhookVerifyToken("verify-me", "verify-me")).toBe(true)
    expect(verifyWebhookVerifyToken("verify-me ", "verify-me")).toBe(false)
    expect(verifyWebhookVerifyToken("verify", "verify-me")).toBe(false)
  })

  it("rejects missing values", () => {
    expect(verifyWebhookVerifyToken(null, "verify-me")).toBe(false)
    expect(verifyWebhookVerifyToken("verify-me", undefined)).toBe(false)
    expect(verifyWebhookVerifyToken("", "")).toBe(false)
  })
})

describe("verifyMetaSignature", () => {
  const secret = "app-secret"
  const payload = JSON.stringify({ object: "page" })
  const digest = createHmac("sha256", secret).update(payload).digest("hex")

  it("accepts a valid sha256 signature", () => {
    expect(verifyMetaSignature(payload, `sha256=${digest}`, secret)).toBe(true)
  })

  it("rejects signatures with trailing garbage that Buffer.from(hex) would silently drop", () => {
    expect(verifyMetaSignature(payload, `sha256=${digest}zz`, secret)).toBe(false)
  })

  it("rejects wrong algorithm or digest", () => {
    expect(verifyMetaSignature(payload, `sha1=${digest}`, secret)).toBe(false)
    expect(verifyMetaSignature(payload, `sha256=${"0".repeat(64)}`, secret)).toBe(false)
    expect(verifyMetaSignature(payload, "", secret)).toBe(false)
  })
})
