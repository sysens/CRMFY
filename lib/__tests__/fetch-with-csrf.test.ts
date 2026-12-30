import { beforeEach, describe, expect, it, vi } from "vitest"

const { getAuthToken, clearCsrfToken } = vi.hoisted(() => ({
  getAuthToken: vi.fn<() => Promise<string | null>>(),
  clearCsrfToken: vi.fn<() => void>(),
}))

vi.mock("@/lib/client/api", () => ({
  getAuthToken,
  clearCsrfToken,
}))

import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"

describe("fetchWithCsrf", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal("fetch", vi.fn())
  })

  it("adds csrf headers to mutating requests", async () => {
    getAuthToken.mockResolvedValue("token-1")
    vi.mocked(fetch).mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    )

    await fetchWithCsrf("/api/auth/logout", { method: "POST" })

    expect(fetch).toHaveBeenCalledTimes(1)
    const headers = new Headers(vi.mocked(fetch).mock.calls[0]?.[1]?.headers)
    expect(headers.get("x-csrf-token")).toBe("token-1")
  })

  it("refreshes the csrf token and retries once on csrf failure", async () => {
    getAuthToken.mockResolvedValueOnce("stale-token").mockResolvedValueOnce("fresh-token")

    vi.mocked(fetch)
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "Invalid CSRF token" }), {
          status: 403,
          headers: { "Content-Type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )

    const response = await fetchWithCsrf("/api/auth/logout", { method: "POST" })

    expect(fetch).toHaveBeenCalledTimes(2)
    expect(clearCsrfToken).toHaveBeenCalledTimes(1)

    const firstHeaders = new Headers(vi.mocked(fetch).mock.calls[0]?.[1]?.headers)
    const secondHeaders = new Headers(vi.mocked(fetch).mock.calls[1]?.[1]?.headers)

    expect(firstHeaders.get("x-csrf-token")).toBe("stale-token")
    expect(secondHeaders.get("x-csrf-token")).toBe("fresh-token")
    expect(response.status).toBe(200)
  })

  it("explains a lost connection in Uzbek, but passes an abort through unchanged", async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError("Failed to fetch"))
    await expect(fetchWithCsrf("/api/tasks")).rejects.toThrow(/^Internet aloqasi yo'q/)

    const abort = new DOMException("The operation was aborted.", "AbortError")
    vi.mocked(fetch).mockRejectedValueOnce(abort)
    await expect(fetchWithCsrf("/api/tasks")).rejects.toBe(abort)
  })
})
