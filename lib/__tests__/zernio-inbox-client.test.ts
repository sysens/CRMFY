import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/server/logger", () => ({
  logger: {
    debug: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  },
}))

import {
  listInboxConversations,
  ZernioInboxRateLimitError,
} from "@/lib/server/zernio-inbox-client"

describe("zernio inbox client", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it("throws a typed rate-limit error after retry attempts are exhausted", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          details: {
            retryAfterSeconds: 0,
          },
        }),
        {
          status: 429,
          headers: {
            "retry-after": "0",
          },
        }
      )
    )
    vi.stubGlobal("fetch", fetchMock)

    await expect(
      listInboxConversations("zernio-token", {
        accountId: "social-account-1",
        limit: 1,
      })
    ).rejects.toBeInstanceOf(ZernioInboxRateLimitError)

    expect(fetchMock).toHaveBeenCalledTimes(3)
  })
})
