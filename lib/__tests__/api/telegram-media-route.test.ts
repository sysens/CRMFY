import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const getAuth = vi.fn()
const findFirstChannelAccount = vi.fn()
const redisGet = vi.fn()
const mediaRateLimiter = vi.fn()
const findFirstMessage = vi.fn()
const waitForMediaResponse = vi.fn()
const publish = vi.fn()
const hasResourceActionForAuth = vi.fn()

vi.hoisted(() => {
  process.env.REDIS_URL = "redis://127.0.0.1:6379"
})

vi.mock("ioredis", () => ({
  Redis: class {
    on = vi.fn()
    publish = publish
  },
}))

vi.mock("@/lib/server/auth", () => ({
  getAuth,
}))

vi.mock("@/lib/server/permissions", () => ({ hasResourceActionForAuth }))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    channelAccount: {
      findFirst: findFirstChannelAccount,
    },
    message: {
      findFirst: findFirstMessage,
      updateMany: vi.fn(),
    },
  },
}))

vi.mock("@/lib/server/redis", () => ({
  redis: {
    get: redisGet,
    setex: vi.fn(),
  },
}))

vi.mock("@/lib/server/telegram-media-handler", () => ({
  buildTelegramMediaCacheKey: (channelAccountId: string, fileId: string) =>
    `telegram:media-url:${channelAccountId}:${fileId}`,
  cacheTelegramMediaResponse: vi.fn(async () => {}),
  TELEGRAM_MEDIA_WAIT_TIMEOUT_MS: 180_000,
  waitForMediaResponse,
}))

vi.mock("@/lib/server/logger", () => ({
  logger: {
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}))

vi.mock("@/lib/server/rate-limit", () => ({
  mediaRateLimiter,
  getRateLimitHeaders: vi.fn(() => ({})),
  resolveRateLimitOnError: vi.fn((strategy: 'allow' | 'deny' | 'memory-fallback') => strategy),
}))

describe("GET /api/media/telegram", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getAuth.mockResolvedValue({
      user: { id: "user-1" },
      workspace: { id: "ws-1" },
    })
    mediaRateLimiter.mockResolvedValue({ allowed: true, retryAfter: 0 })
    hasResourceActionForAuth.mockResolvedValue(true)
    publish.mockResolvedValue(1)
  })

  it("requires access to the inbox", async () => {
    hasResourceActionForAuth.mockResolvedValue(false)
    const { GET } = await import("@/app/api/media/telegram/route")

    const response = await GET(
      new NextRequest("http://localhost:3000/api/media/telegram?url=tg://account-1/file-1")
    )

    expect(response.status).toBe(403)
    expect(hasResourceActionForAuth).toHaveBeenCalledWith(expect.anything(), "inbox", "view")
    expect(findFirstChannelAccount).not.toHaveBeenCalled()
  })

  it("answers at once when no telegram-service is running", async () => {
    findFirstChannelAccount.mockResolvedValueOnce({ id: "account-1" })
    redisGet.mockResolvedValueOnce(null)
    publish.mockResolvedValueOnce(0)
    const { GET } = await import("@/app/api/media/telegram/route")

    const response = await GET(
      new NextRequest("http://localhost:3000/api/media/telegram?url=tg://account-1/file-1")
    )

    expect(response.status).toBe(503)
    expect(waitForMediaResponse).not.toHaveBeenCalled()
  })

  it("rejects tg:// media access when the channel account is outside the workspace", async () => {
    findFirstChannelAccount.mockResolvedValueOnce(null)

    const { GET } = await import("@/app/api/media/telegram/route")

    const response = await GET(
      new NextRequest("http://localhost:3000/api/media/telegram?url=tg://account-2/file-1")
    )

    expect(response.status).toBe(403)
  })

  it("allows tg:// media access when the channel account belongs to the workspace", async () => {
    findFirstChannelAccount.mockResolvedValueOnce({ id: "account-1" })
    redisGet.mockResolvedValueOnce("https://cdn.crmfy.test/file.webp")

    const { GET } = await import("@/app/api/media/telegram/route")

    const response = await GET(
      new NextRequest("http://localhost:3000/api/media/telegram?url=tg://account-1/file-1")
    )

    expect(response.status).toBe(307)
    expect(response.headers.get("location")).toBe("https://cdn.crmfy.test/file.webp")
  })

  it("sends the stored media type with the download request", async () => {
    findFirstChannelAccount.mockResolvedValueOnce({ id: "account-1" })
    redisGet.mockResolvedValueOnce(null)
    findFirstMessage.mockResolvedValueOnce({ mediaType: "audio/ogg" })
    waitForMediaResponse.mockResolvedValueOnce({ success: true, url: "https://cdn.crmfy.test/voice" })

    const { GET } = await import("@/app/api/media/telegram/route")

    const response = await GET(
      new NextRequest("http://localhost:3000/api/media/telegram?url=tg://account-1/file-1")
    )

    expect(response.status).toBe(307)
    expect(findFirstMessage).toHaveBeenCalledWith({
      where: { workspaceId: "ws-1", mediaUrl: "tg://account-1/file-1" },
      select: { mediaType: true },
    })
    expect(JSON.parse(publish.mock.calls[0]?.[1] as string)).toMatchObject({ fileId: "file-1", mediaType: "audio/ogg" })
  })
})
