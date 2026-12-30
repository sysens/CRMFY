import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/server/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

import { validateApiKey } from "@/lib/server/zernio-client"

describe("validateApiKey", () => {
  afterEach(() => vi.unstubAllGlobals())

  it.each([
    [200, true],
    [401, false],
    [403, false],
  ])("answers for status %i: %s", async (status, expected) => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ profiles: [] }), { status })))

    expect(await validateApiKey("zrn_key_12345")).toBe(expected)
  })

  it("does not call a key wrong when Zernio is down, limits requests or cannot be reached", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("", { status: 503 }))
      .mockResolvedValueOnce(new Response("", { status: 429 }))
      .mockRejectedValueOnce(new TypeError("fetch failed"))
    vi.stubGlobal("fetch", fetchMock)

    for (let attempt = 0; attempt < 3; attempt += 1) {
      await expect(validateApiKey("zrn_key_12345")).rejects.toThrow()
    }
  })
})
