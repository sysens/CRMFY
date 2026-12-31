import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  hasResourceActionForAuth: vi.fn(),
  assertConversationAccess: vi.fn(),
  conversationFindFirst: vi.fn(),
  rateLimit: vi.fn(),
  fetch: vi.fn(),
  messageFindFirst: vi.fn(),
  messageUpdate: vi.fn(),
  uploadFile: vi.fn(),
  broadcast: vi.fn(),
}))

vi.mock("@/lib/server/auth", () => ({
  getAuth: vi.fn(async () => ({ user: { id: "user-1" }, workspace: { id: "ws-1" }, membership: { role: "member" } })),
}))
vi.mock("@/lib/server/csrf", () => ({
  validateCsrfToken: vi.fn(async () => ({ valid: true })),
  isMutatingMethod: () => true,
}))
vi.mock("@/lib/server/permissions", () => ({
  hasPermissionForAuth: vi.fn(async () => true),
  hasResourceActionForAuth: mocks.hasResourceActionForAuth,
}))
vi.mock("@/lib/server/rate-limit", () => ({ rateLimit: mocks.rateLimit }))
vi.mock("@/lib/server/services/conversation-access", () => ({ assertConversationAccess: mocks.assertConversationAccess }))
vi.mock("@/lib/server/logger", () => ({
  logger: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}))
vi.mock("@/lib/server/db", () => ({
  prisma: {
    conversation: { findFirst: mocks.conversationFindFirst },
    message: { findFirst: mocks.messageFindFirst, update: mocks.messageUpdate },
  },
  getIsolatedPrisma: vi.fn(() => ({})),
  runWithDbRequestScope: vi.fn(async (_scope: unknown, fn: () => Promise<Response>) => fn()),
}))

vi.mock("@/lib/server/storage", () => ({
  generateUnguessableStorageSegment: () => "random",
  uploadFile: mocks.uploadFile,
}))
vi.mock("@/lib/server/realtime", () => ({ broadcastConversationUpdated: mocks.broadcast }))

import { POST as saveRecording } from "../call-recording/route"
import { POST as signalCall } from "../call/[callId]/route"
import { POST as startCall } from "../call/route"
import { GET as listMedia } from "../media/route"

const URL_BASE = "http://localhost/api/inbox/conversations/conv-1/telegram"
const params = Promise.resolve({ id: "conv-1", callId: "call-1" })

const getMedia = (query: string) => listMedia(new NextRequest(`${URL_BASE}/media?${query}`), { params })
const postCall = () => startCall(new NextRequest(`${URL_BASE}/call`, { method: "POST" }), { params })
const postSignal = (body: unknown) =>
  signalCall(new NextRequest(`${URL_BASE}/call/call-1`, { method: "POST", body: JSON.stringify(body) }), { params })

const VOICE = Buffer.concat([Buffer.from("OggS"), Buffer.alloc(24), Buffer.from("OpusHead"), Buffer.alloc(40)])
const postRecording = (body: Buffer = VOICE, answeredAt = "1800000000", contentType = "audio/ogg") =>
  saveRecording(
    new NextRequest(`${URL_BASE}/call-recording?answeredAt=${answeredAt}`, {
      method: "POST",
      headers: { "Content-Type": contentType },
      body: new Uint8Array(body),
    }),
    { params }
  )

const conversationOf = (provider: string, accountType?: string) => ({
  id: "conv-1",
  externalChatId: "42",
  channelAccountId: "acc-1",
  channelAccount: { id: "acc-1", provider, credentials: { accountType } },
})
const requestedUrl = () => new URL(String(mocks.fetch.mock.calls[0][0]))

describe("Telegram suhbatining stikerlari va qo'ng'irog'i", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal("fetch", mocks.fetch)
    mocks.hasResourceActionForAuth.mockResolvedValue(true)
    mocks.assertConversationAccess.mockResolvedValue(undefined)
    mocks.rateLimit.mockResolvedValue({ isAllowed: true })
    mocks.conversationFindFirst.mockResolvedValue(conversationOf("telegram"))
    mocks.fetch.mockResolvedValue(Response.json({ gifs: [], nextOffset: null }))
  })
  afterEach(() => vi.unstubAllGlobals())

  it("GIF qidiruvini suhbatning o'z akkaunti nomidan so'raydi", async () => {
    const response = await getMedia("list=gifs&q=salom&channelAccountId=begona")
    expect(await response.json()).toEqual({ channelAccountId: "acc-1", gifs: [], nextOffset: null })
    expect(requestedUrl().pathname).toBe("/gifs")
    expect(Object.fromEntries(requestedUrl().searchParams)).toEqual({ channelAccountId: "acc-1", q: "salom" })
  })

  it("noto'g'ri so'rovni xizmatga yubormaydi", async () => {
    expect((await getMedia("list=boshqa")).status).toBe(400)
    expect((await getMedia("list=stickers&setId=1%262")).status).toBe(400)
    expect((await postSignal({ message: { "@type": "MediaState", muted: true } })).status).toBe(400)
    expect((await postSignal({ message: { "@type": "offer", sdp: "x".repeat(12_001) } })).status).toBe(400)
    expect(mocks.fetch).not.toHaveBeenCalled()
  })

  it("yozish huquqi yoki suhbatga ruxsati yo'q xodimga ishlamaydi", async () => {
    mocks.hasResourceActionForAuth.mockResolvedValue(false)
    for (const response of [await getMedia("list=gifs"), await postCall(), await postSignal({ end: "hangup" }), await postRecording()]) {
      expect(response.status).toBe(403)
    }
    mocks.hasResourceActionForAuth.mockResolvedValue(true)
    mocks.conversationFindFirst.mockResolvedValue(null)
    for (const response of [await getMedia("list=gifs"), await postCall(), await postSignal({ end: "hangup" }), await postRecording()]) {
      expect(response.status).toBe(404)
    }
    expect(mocks.fetch).not.toHaveBeenCalled()
  })

  it.each([
    ["whatsapp", undefined],
    ["telegram", "bot"],
  ])("%s (%s) suhbatida bunday imkoniyat yo'qligini aytadi", async (provider, accountType) => {
    mocks.conversationFindFirst.mockResolvedValue(conversationOf(provider, accountType))
    const response = await postCall()
    expect(response.ok).toBe(false)
    expect((await response.json()).error).toMatch(/faqat Telegram akkaunti/)
    expect(mocks.fetch).not.toHaveBeenCalled()
  })

  it("qo'ng'iroq holatini yo'l-yo'lakay o'tkazib turadi", async () => {
    const events = '{"type":"started","callId":"call-1"}\n{"type":"ringing"}\n'
    mocks.fetch.mockResolvedValue(new Response(events))
    const response = await postCall()
    expect(response.headers.get("content-type")).toBe("application/x-ndjson")
    expect(response.headers.get("cache-control")).toContain("no-transform")
    expect(await response.text()).toBe(events)
    expect(Object.fromEntries(requestedUrl().searchParams)).toEqual({ channelAccountId: "acc-1", chatId: "42" })
  })

  it("bir daqiqada juda ko'p qo'ng'iroq qildirmaydi", async () => {
    mocks.rateLimit.mockResolvedValue({ isAllowed: false })
    expect((await postCall()).status).toBe(429)
    expect(mocks.fetch).not.toHaveBeenCalled()
  })

  it("ulanish xabarini va tugatishni xizmatga yetkazadi", async () => {
    mocks.fetch.mockImplementation(async () => Response.json({ success: true }))
    const message = { "@type": "candidate", sdp: "candidate:1", mid: "0", mline: 0 }
    expect((await postSignal({ message })).status).toBe(200)
    expect((await postSignal({ end: "hangup" })).status).toBe(200)
    expect(Object.fromEntries(requestedUrl().searchParams)).toEqual({ channelAccountId: "acc-1", callId: "call-1" })
    expect(mocks.fetch.mock.calls.map(([, init]) => JSON.parse(init.body))).toEqual([{ message }, { end: "hangup" }])
  })

  describe("qo'ng'iroq yozuvi", () => {
    beforeEach(() => {
      mocks.messageFindFirst.mockResolvedValue({ id: "m-1", mediaUrl: null })
      mocks.uploadFile.mockImplementation(async (_file: Buffer, key: string) => `https://files.test/${key}`)
    })
    afterEach(() => void vi.useRealTimers())

    it("shu qo'ng'iroqning chatdagi xabariga biriktiriladi", async () => {
      expect((await postRecording()).status).toBe(200)
      expect(mocks.messageFindFirst).toHaveBeenCalledWith({
        where: {
          workspaceId: "ws-1",
          conversationId: "conv-1",
          direction: "out",
          callType: "outgoing",
          createdAt: { gte: new Date(1_800_000_000_000) },
        },
        orderBy: { createdAt: "asc" },
        select: { id: true, mediaUrl: true },
      })
      expect(mocks.uploadFile).toHaveBeenCalledWith(VOICE, "telegram-recordings/ws-1/random.ogg", "audio/ogg")
      expect(mocks.messageUpdate).toHaveBeenCalledWith({
        where: { id: "m-1" },
        data: { mediaUrl: "https://files.test/telegram-recordings/ws-1/random.ogg", mediaType: "audio/ogg" },
      })
      expect(mocks.broadcast).toHaveBeenCalledWith("ws-1", "conv-1", { messageId: "m-1", recordingReady: true })
      // Mijoz tomonga hech narsa ketmaydi
      expect(mocks.fetch).not.toHaveBeenCalled()
    })

    it("qo'ng'iroq xabari kechiksa kutadi, umuman kelmasa qayta yuborishni so'raydi", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout"] })
      mocks.messageFindFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(null)
      const late = postRecording()
      await vi.advanceTimersByTimeAsync(3_000)
      expect((await late).status).toBe(200)
      expect(mocks.messageUpdate).toHaveBeenCalledOnce()

      mocks.messageFindFirst.mockResolvedValue(null)
      const never = postRecording()
      await vi.advanceTimersByTimeAsync(20_000)
      expect((await never).status).toBe(503)
      expect(mocks.uploadFile).toHaveBeenCalledOnce()
    })

    it("saqlangan yozuvni almashtirmaydi", async () => {
      mocks.messageFindFirst.mockResolvedValue({ id: "m-1", mediaUrl: "https://files.test/a.ogg" })
      expect((await postRecording()).status).toBe(200)
      expect(mocks.uploadFile).not.toHaveBeenCalled()
      expect(mocks.messageUpdate).not.toHaveBeenCalled()
    })

    it("ovoz bo'lmagan yoki juda katta faylni olmaydi", async () => {
      const responses = [
        await postRecording(Buffer.from("<html><script>alert(1)</script></html>")),
        await postRecording(Buffer.concat([VOICE, Buffer.alloc(10 * 1024 * 1024)])),
        await postRecording(VOICE, "kecha"),
        await postRecording(VOICE, "1800000000", "text/html"),
      ]
      expect(responses.map(({ status }) => status)).toEqual([400, 400, 400, 400])
      expect(mocks.uploadFile).not.toHaveBeenCalled()
    })
  })
})
