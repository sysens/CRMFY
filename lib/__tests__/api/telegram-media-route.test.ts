import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const getAuth = vi.fn()
const findFirstChannelAccount = vi.fn()
const redisGet = vi.fn()
const mediaRateLimiter = vi.fn()
const mediaPickerRateLimiter = vi.fn()
const findFirstMessage = vi.fn()
const waitForMediaResponse = vi.fn()
const publish = vi.fn()
const hasResourceActionForAuth = vi.fn()
const processTelegramMediaJob = vi.fn()
const fetchMock = vi.fn()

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

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (task: () => unknown) => task(),
}))

vi.mock("@/lib/server/telegram-media-job", () => ({ processTelegramMediaJob }))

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
  mediaPickerRateLimiter,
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
    mediaPickerRateLimiter.mockResolvedValue({ allowed: true, retryAfter: 0 })
    hasResourceActionForAuth.mockResolvedValue(true)
    publish.mockResolvedValue(1)
    processTelegramMediaJob.mockResolvedValue(undefined)
    // The service's own address: by default it is not reachable, so the storage way is used.
    fetchMock.mockRejectedValue(new Error("ECONNREFUSED"))
    vi.stubGlobal("fetch", fetchMock)
  })

  it("streams the file from Telegram at once and keeps a copy", async () => {
    findFirstChannelAccount.mockResolvedValueOnce({ id: "account-1" })
    redisGet.mockResolvedValueOnce(null)
    findFirstMessage.mockResolvedValueOnce({ id: "m-1", conversationId: "c-1", mediaType: "video/mp4" })
    fetchMock.mockResolvedValueOnce(
      new Response("part", {
        status: 206,
        headers: { "content-type": "video/mp4", "content-range": "bytes 0-3/9", "content-length": "4", "set-cookie": "a=b" },
      })
    )
    const { GET } = await import("@/app/api/media/telegram/route")

    const response = await GET(
      new NextRequest("http://localhost:3000/api/media/telegram?url=tg://account-1/1_2_cmVm_9", {
        headers: { range: "bytes=0-" },
      })
    )

    expect(response.status).toBe(206)
    expect(await response.text()).toBe("part")
    expect(response.headers.get("content-range")).toBe("bytes 0-3/9")
    expect(response.headers.get("cache-control")).toContain("private")
    expect(response.headers.get("set-cookie")).toBeNull()
    const [address, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(address).toContain("/media?channelAccountId=account-1&fileId=1_2_cmVm_9&mediaType=video%2Fmp4")
    expect(init.headers).toMatchObject({ Range: "bytes=0-" })
    expect(processTelegramMediaJob).toHaveBeenCalledWith(expect.objectContaining({ messageId: "m-1", workspaceId: "ws-1" }))
    expect(publish).not.toHaveBeenCalled()
  })

  it("shows a sticker or GIF of the picker without storing it", async () => {
    findFirstChannelAccount.mockResolvedValue({ id: "acc-1" })
    fetchMock.mockImplementation(async () => new Response("webp", { status: 200, headers: { "content-type": "image/webp" } }))
    const { GET } = await import("@/app/api/media/telegram/route")
    const get = (query: string) =>
      GET(new NextRequest(`http://localhost/api/media/telegram?url=${encodeURIComponent("tg://acc-1/document_1_2_ab")}&${query}`))

    expect(await (await get("thumb=m")).text()).toBe("webp")
    expect(String(fetchMock.mock.calls[0][0])).toContain("thumb=m")
    expect((await get("type=animation")).status).toBe(200)
    expect(mediaRateLimiter).not.toHaveBeenCalled()
    expect(findFirstMessage).not.toHaveBeenCalled()
    expect(processTelegramMediaJob).not.toHaveBeenCalled()

    expect((await get("thumb=../x")).status).toBe(400)
    expect((await get("type=text%2Fhtml")).status).toBe(400)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("says so when Telegram no longer gives the file", async () => {
    findFirstChannelAccount.mockResolvedValueOnce({ id: "account-1" })
    redisGet.mockResolvedValueOnce(null)
    findFirstMessage.mockResolvedValueOnce({ id: "m-1", conversationId: "c-1", mediaType: "image/jpeg" })
    fetchMock.mockResolvedValueOnce(Response.json({ error: "eskirgan", code: "FILE_REFERENCE_EXPIRED" }, { status: 410 }))
    const { GET } = await import("@/app/api/media/telegram/route")

    const response = await GET(new NextRequest("http://localhost:3000/api/media/telegram?url=tg://account-1/file-1"))

    expect(response.status).toBe(410)
    expect(await response.json()).toMatchObject({ error: "eskirgan" })
    expect(processTelegramMediaJob).not.toHaveBeenCalled()
    expect(publish).not.toHaveBeenCalled()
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

  it("sends the browser to the site's own file address, not to the file domain", async () => {
    vi.stubEnv("NEXT_PUBLIC_FILES_ORIGIN", "https://cdn.crmfy.test")
    findFirstChannelAccount.mockResolvedValue({ id: "account-1" })
    const { GET } = await import("@/app/api/media/telegram/route")
    const open = () => GET(new NextRequest("http://localhost:3000/api/media/telegram?url=tg://account-1/file-1"))

    redisGet.mockResolvedValueOnce("https://cdn.crmfy.test/ws-1/telegram/photo_1.jpg")
    const stored = await open()
    redisGet.mockResolvedValueOnce(null)
    findFirstMessage.mockResolvedValueOnce({ mediaType: "image/jpeg" })
    waitForMediaResponse.mockResolvedValueOnce({ success: true, url: "https://cdn.crmfy.test/ws-1/telegram/photo_1.jpg" })
    const downloaded = await open()
    vi.unstubAllEnvs()

    for (const response of [stored, downloaded]) {
      expect(response.status).toBe(307)
      expect(response.headers.get("location")).toBe("/api/media/storage?key=ws-1%2Ftelegram%2Fphoto_1.jpg")
    }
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
      select: { id: true, conversationId: true, mediaType: true },
    })
    expect(JSON.parse(publish.mock.calls[0]?.[1] as string)).toMatchObject({ fileId: "file-1", mediaType: "audio/ogg" })
  })
})
