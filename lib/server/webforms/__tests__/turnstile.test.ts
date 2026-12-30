import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// Save original env
const originalEnv = { ...process.env }

describe("turnstile", () => {
  beforeEach(() => {
    // Reset env before each test
    delete process.env.WEBFORM_REQUIRE_TURNSTILE
    delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY
    delete process.env.TURNSTILE_SECRET_KEY
    process.env.NODE_ENV = "test"
  })

  afterEach(() => {
    process.env = { ...originalEnv }
    vi.resetModules()
  })

  async function loadModule() {
    return import("../turnstile")
  }

  describe("getTurnstileSiteConfig", () => {
    it("returns required=false in non-production when no env override", async () => {
      const { getTurnstileSiteConfig } = await loadModule()
      const config = getTurnstileSiteConfig()
      expect(config.required).toBe(false)
      expect(config.siteKey).toBeNull()
    })

    it("returns siteKey when NEXT_PUBLIC_TURNSTILE_SITE_KEY is set", async () => {
      process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "test-site-key"
      const { getTurnstileSiteConfig } = await loadModule()
      const config = getTurnstileSiteConfig()
      expect(config.siteKey).toBe("test-site-key")
    })

    it("trims whitespace from siteKey", async () => {
      process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "  site-key-trimmed  "
      const { getTurnstileSiteConfig } = await loadModule()
      const config = getTurnstileSiteConfig()
      expect(config.siteKey).toBe("site-key-trimmed")
    })

    it("returns required=true when WEBFORM_REQUIRE_TURNSTILE is true", async () => {
      process.env.WEBFORM_REQUIRE_TURNSTILE = "true"
      const { getTurnstileSiteConfig } = await loadModule()
      const config = getTurnstileSiteConfig()
      expect(config.required).toBe(true)
    })

    it("returns required=true when WEBFORM_REQUIRE_TURNSTILE is 1", async () => {
      process.env.WEBFORM_REQUIRE_TURNSTILE = "1"
      const { getTurnstileSiteConfig } = await loadModule()
      const config = getTurnstileSiteConfig()
      expect(config.required).toBe(true)
    })

    it("returns required=true when WEBFORM_REQUIRE_TURNSTILE is yes", async () => {
      process.env.WEBFORM_REQUIRE_TURNSTILE = "yes"
      const { getTurnstileSiteConfig } = await loadModule()
      const config = getTurnstileSiteConfig()
      expect(config.required).toBe(true)
    })

    it("returns required=false when WEBFORM_REQUIRE_TURNSTILE is false", async () => {
      process.env.WEBFORM_REQUIRE_TURNSTILE = "false"
      const { getTurnstileSiteConfig } = await loadModule()
      const config = getTurnstileSiteConfig()
      expect(config.required).toBe(false)
    })

    it("returns required=false when WEBFORM_REQUIRE_TURNSTILE is 0", async () => {
      process.env.WEBFORM_REQUIRE_TURNSTILE = "0"
      const { getTurnstileSiteConfig } = await loadModule()
      const config = getTurnstileSiteConfig()
      expect(config.required).toBe(false)
    })

    it("returns required=false when WEBFORM_REQUIRE_TURNSTILE is no", async () => {
      process.env.WEBFORM_REQUIRE_TURNSTILE = "no"
      const { getTurnstileSiteConfig } = await loadModule()
      const config = getTurnstileSiteConfig()
      expect(config.required).toBe(false)
    })

    it("falls back to NODE_ENV check for unrecognized override value", async () => {
      process.env.WEBFORM_REQUIRE_TURNSTILE = "invalid"
      process.env.NODE_ENV = "test"
      const { getTurnstileSiteConfig } = await loadModule()
      const config = getTurnstileSiteConfig()
      expect(config.required).toBe(false)
    })

    it("returns null siteKey when env is empty string", async () => {
      process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = ""
      const { getTurnstileSiteConfig } = await loadModule()
      const config = getTurnstileSiteConfig()
      expect(config.siteKey).toBeNull()
    })

    it("returns null siteKey when env is only whitespace", async () => {
      process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "   "
      const { getTurnstileSiteConfig } = await loadModule()
      const config = getTurnstileSiteConfig()
      expect(config.siteKey).toBeNull()
    })
  })

  describe("getTurnstileServerConfig", () => {
    it("returns secretKey when TURNSTILE_SECRET_KEY is set", async () => {
      process.env.TURNSTILE_SECRET_KEY = "test-secret"
      const { getTurnstileServerConfig } = await loadModule()
      const config = getTurnstileServerConfig()
      expect(config.secretKey).toBe("test-secret")
    })

    it("returns null secretKey when not set", async () => {
      const { getTurnstileServerConfig } = await loadModule()
      const config = getTurnstileServerConfig()
      expect(config.secretKey).toBeNull()
    })

    it("trims whitespace from secretKey", async () => {
      process.env.TURNSTILE_SECRET_KEY = "  secret-trimmed  "
      const { getTurnstileServerConfig } = await loadModule()
      const config = getTurnstileServerConfig()
      expect(config.secretKey).toBe("secret-trimmed")
    })

    it("inherits site config fields", async () => {
      process.env.WEBFORM_REQUIRE_TURNSTILE = "true"
      process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "site-key"
      process.env.TURNSTILE_SECRET_KEY = "secret-key"
      const { getTurnstileServerConfig } = await loadModule()
      const config = getTurnstileServerConfig()
      expect(config.required).toBe(true)
      expect(config.siteKey).toBe("site-key")
      expect(config.secretKey).toBe("secret-key")
    })
  })

  describe("getTurnstileConfigError", () => {
    it("returns null when turnstile is not required", async () => {
      process.env.WEBFORM_REQUIRE_TURNSTILE = "false"
      const { getTurnstileConfigError } = await loadModule()
      expect(getTurnstileConfigError()).toBeNull()
    })

    it("returns error when required but keys missing", async () => {
      process.env.WEBFORM_REQUIRE_TURNSTILE = "true"
      const { getTurnstileConfigError } = await loadModule()
      const error = getTurnstileConfigError()
      expect(error).toBeTruthy()
      expect(error).toContain("TURNSTILE_SECRET_KEY")
    })

    it("returns error when required and only site key set", async () => {
      process.env.WEBFORM_REQUIRE_TURNSTILE = "true"
      process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "site-key"
      const { getTurnstileConfigError } = await loadModule()
      expect(getTurnstileConfigError()).toBeTruthy()
    })

    it("returns error when required and only secret key set", async () => {
      process.env.WEBFORM_REQUIRE_TURNSTILE = "true"
      process.env.TURNSTILE_SECRET_KEY = "secret-key"
      const { getTurnstileConfigError } = await loadModule()
      expect(getTurnstileConfigError()).toBeTruthy()
    })

    it("returns null when required and both keys set", async () => {
      process.env.WEBFORM_REQUIRE_TURNSTILE = "true"
      process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "site-key"
      process.env.TURNSTILE_SECRET_KEY = "secret-key"
      const { getTurnstileConfigError } = await loadModule()
      expect(getTurnstileConfigError()).toBeNull()
    })
  })

  describe("verifyTurnstileToken", () => {
    it("returns success when turnstile is not required", async () => {
      process.env.WEBFORM_REQUIRE_TURNSTILE = "false"
      const { verifyTurnstileToken } = await loadModule()
      const result = await verifyTurnstileToken("any-token", "127.0.0.1")
      expect(result).toEqual({ success: true })
    })

    it("returns error when required but secret key missing", async () => {
      process.env.WEBFORM_REQUIRE_TURNSTILE = "true"
      process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "site-key"
      const { verifyTurnstileToken } = await loadModule()
      const result = await verifyTurnstileToken("token", "127.0.0.1")
      expect(result.success).toBe(false)
      if (!result.success) {
        expect(result.errorCodes).toContain("missing-turnstile-secret")
      }
    })

    it("returns error on HTTP failure from Cloudflare", async () => {
      process.env.WEBFORM_REQUIRE_TURNSTILE = "true"
      process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "site-key"
      process.env.TURNSTILE_SECRET_KEY = "secret-key"

      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
      }))

      const { verifyTurnstileToken } = await loadModule()
      const result = await verifyTurnstileToken("token", "127.0.0.1")
      expect(result.success).toBe(false)
      if (!result.success) {
        expect(result.errorCodes).toContain("turnstile-http-500")
      }

      vi.unstubAllGlobals()
    })

    it.each([
      ["is unreachable or too slow", () => Promise.reject(new DOMException("timed out", "TimeoutError"))],
      ["answers with a page instead of JSON", async () => new Response("<html></html>")],
    ])("does not let the visitor through when Cloudflare %s", async (_name, answer) => {
      process.env.WEBFORM_REQUIRE_TURNSTILE = "true"
      process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "site-key"
      process.env.TURNSTILE_SECRET_KEY = "secret-key"
      const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(answer)
      vi.stubGlobal("fetch", fetchMock)

      const { verifyTurnstileToken } = await loadModule()

      expect(await verifyTurnstileToken("token", "127.0.0.1")).toEqual({
        success: false,
        errorCodes: ["turnstile-unavailable"],
      })
      expect(fetchMock.mock.calls[0]?.[1].signal).toBeInstanceOf(AbortSignal)

      vi.unstubAllGlobals()
    })

    it("returns success on valid Cloudflare response", async () => {
      process.env.WEBFORM_REQUIRE_TURNSTILE = "true"
      process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "site-key"
      process.env.TURNSTILE_SECRET_KEY = "secret-key"

      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ success: true, hostname: "example.com" }),
      }))

      const { verifyTurnstileToken } = await loadModule()
      const result = await verifyTurnstileToken("token", "127.0.0.1")
      expect(result.success).toBe(true)

      vi.unstubAllGlobals()
    })

    it("returns error on verification failure from Cloudflare", async () => {
      process.env.WEBFORM_REQUIRE_TURNSTILE = "true"
      process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "site-key"
      process.env.TURNSTILE_SECRET_KEY = "secret-key"

      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          success: false,
          "error-codes": ["invalid-input-response"],
        }),
      }))

      const { verifyTurnstileToken } = await loadModule()
      const result = await verifyTurnstileToken("token", "127.0.0.1")
      expect(result.success).toBe(false)
      if (!result.success) {
        expect(result.errorCodes).toContain("invalid-input-response")
      }

      vi.unstubAllGlobals()
    })

    it("returns generic error when error-codes is missing", async () => {
      process.env.WEBFORM_REQUIRE_TURNSTILE = "true"
      process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "site-key"
      process.env.TURNSTILE_SECRET_KEY = "secret-key"

      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ success: false }),
      }))

      const { verifyTurnstileToken } = await loadModule()
      const result = await verifyTurnstileToken("token", "127.0.0.1")
      expect(result.success).toBe(false)
      if (!result.success) {
        expect(result.errorCodes).toContain("turnstile-verification-failed")
      }

      vi.unstubAllGlobals()
    })

    it("sends remoteip when IP is not 'unknown'", async () => {
      process.env.WEBFORM_REQUIRE_TURNSTILE = "true"
      process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "site-key"
      process.env.TURNSTILE_SECRET_KEY = "secret-key"

      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ success: true }),
      })
      vi.stubGlobal("fetch", fetchMock)

      const { verifyTurnstileToken } = await loadModule()
      await verifyTurnstileToken("token", "192.168.1.1")

      const body = fetchMock.mock.calls[0][1].body as string
      expect(body).toContain("remoteip=192.168.1.1")

      vi.unstubAllGlobals()
    })

    it("does not send remoteip when IP is 'unknown'", async () => {
      process.env.WEBFORM_REQUIRE_TURNSTILE = "true"
      process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "site-key"
      process.env.TURNSTILE_SECRET_KEY = "secret-key"

      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ success: true }),
      })
      vi.stubGlobal("fetch", fetchMock)

      const { verifyTurnstileToken } = await loadModule()
      await verifyTurnstileToken("token", "unknown")

      const body = fetchMock.mock.calls[0][1].body as string
      expect(body).not.toContain("remoteip")

      vi.unstubAllGlobals()
    })

    it("validates hostname mismatch", async () => {
      process.env.WEBFORM_REQUIRE_TURNSTILE = "true"
      process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "site-key"
      process.env.TURNSTILE_SECRET_KEY = "secret-key"

      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ success: true, hostname: "evil.com" }),
      }))

      const { verifyTurnstileToken } = await loadModule()
      const result = await verifyTurnstileToken("token", "127.0.0.1", {
        expectedHostname: "example.com",
      })
      expect(result.success).toBe(false)
      if (!result.success) {
        expect(result.errorCodes).toContain("turnstile-hostname-mismatch")
      }

      vi.unstubAllGlobals()
    })

    it("validates action mismatch", async () => {
      process.env.WEBFORM_REQUIRE_TURNSTILE = "true"
      process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "site-key"
      process.env.TURNSTILE_SECRET_KEY = "secret-key"

      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ success: true, action: "wrong-action" }),
      }))

      const { verifyTurnstileToken } = await loadModule()
      const result = await verifyTurnstileToken("token", "127.0.0.1", {
        expectedAction: "submit",
      })
      expect(result.success).toBe(false)
      if (!result.success) {
        expect(result.errorCodes).toContain("turnstile-action-mismatch")
      }

      vi.unstubAllGlobals()
    })

    it("validates cdata mismatch", async () => {
      process.env.WEBFORM_REQUIRE_TURNSTILE = "true"
      process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "site-key"
      process.env.TURNSTILE_SECRET_KEY = "secret-key"

      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ success: true, cdata: "wrong-cdata" }),
      }))

      const { verifyTurnstileToken } = await loadModule()
      const result = await verifyTurnstileToken("token", "127.0.0.1", {
        expectedCdata: "expected-cdata",
      })
      expect(result.success).toBe(false)
      if (!result.success) {
        expect(result.errorCodes).toContain("turnstile-cdata-mismatch")
      }

      vi.unstubAllGlobals()
    })

    it("passes all validation options when they match", async () => {
      process.env.WEBFORM_REQUIRE_TURNSTILE = "true"
      process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "site-key"
      process.env.TURNSTILE_SECRET_KEY = "secret-key"

      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          success: true,
          hostname: "example.com",
          action: "submit",
          cdata: "my-data",
        }),
      }))

      const { verifyTurnstileToken } = await loadModule()
      const result = await verifyTurnstileToken("token", "127.0.0.1", {
        expectedHostname: "example.com",
        expectedAction: "submit",
        expectedCdata: "my-data",
      })
      expect(result.success).toBe(true)

      vi.unstubAllGlobals()
    })
  })
})
