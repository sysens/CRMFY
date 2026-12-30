import { beforeEach, describe, expect, it, vi } from "vitest"

const { conversationFindFirst, conversationFindMany, trigger, invalidateConversationsCache, redisMock } = vi.hoisted(() => ({
  conversationFindFirst: vi.fn(),
  conversationFindMany: vi.fn(),
  trigger: vi.fn(),
  invalidateConversationsCache: vi.fn(async () => {}),
  redisMock: {
    lpush: vi.fn(async () => 1),
    ltrim: vi.fn(async () => "OK"),
    expire: vi.fn(async () => 1),
  },
}))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    conversation: {
      findFirst: conversationFindFirst,
      findMany: conversationFindMany,
    },
  },
}))

vi.mock("@/lib/server/redis", () => ({
  redis: redisMock,
}))

vi.mock("@/lib/server/cache/workspace-cache", () => ({ invalidateConversationsCache }))

vi.mock("@/lib/server/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

vi.mock("pusher", () => ({
  default: vi.fn(function () { return { trigger } }),
}))

// vitest.setup.ts @/lib/server/pusher'ni global mock qiladi — bu yerda haqiqiy modul kerak.
vi.mock("@/lib/server/pusher", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/pusher")>()),
}))

describe("inbox realtime fan-out to private user channels", () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    vi.stubEnv("PUSHER_APP_ID", "app")
    vi.stubEnv("NEXT_PUBLIC_PUSHER_KEY", "key")
    vi.stubEnv("PUSHER_SECRET", "secret")
    vi.stubEnv("NEXT_PUBLIC_PUSHER_CLUSTER", "eu")
    trigger.mockResolvedValue({})
    const { __resetConversationAudienceCache } = await import("@/lib/server/inbox/realtime-recipients")
    __resetConversationAudienceCache()
  })

  it("extracts conversation ids from single and batched payloads", async () => {
    const { extractRealtimeConversationIds } = await import("@/lib/server/inbox/realtime-recipients")
    expect(extractRealtimeConversationIds({ conversationId: "c1" })).toEqual(["c1"])
    expect(
      extractRealtimeConversationIds({ items: [{ conversationId: "c1" }, { conversationId: "c2" }, {}] })
    ).toEqual(["c1", "c2"])
    expect(extractRealtimeConversationIds(null)).toEqual([])
  })

  it("sends message.received to the eligible users' private channels with the same trace", async () => {
    conversationFindMany.mockResolvedValue([
      {
        id: "conv-1",
        assignedUserId: null,
        channelAccount: { userId: "owner-1", members: [{ userId: "member-1" }] },
        lead: null,
        contact: null,
        workspace: { inboxRoutingMode: "per_user" },
      },
    ])

    const { broadcastRealtime } = await import("@/lib/server/realtime")
    await broadcastRealtime("ws-1", {
      type: "message.received",
      payload: { conversationId: "conv-1", messageId: "m1", message: { id: "m1", text: "Salom" } },
    })

    const workspaceCall = trigger.mock.calls.find(([channels]) =>
      (channels as string[]).includes("private-workspace-ws-1-inbox")
    )
    const userCall = trigger.mock.calls.find(([channels]) =>
      (channels as string[]).some((channel) => channel.startsWith("private-user-"))
    )

    expect(workspaceCall).toBeDefined()
    expect(userCall?.[0]).toEqual(expect.arrayContaining(["private-user-owner-1", "private-user-member-1"]))
    expect(userCall?.[1]).toBe("message.received")
    const workspaceTrace = (workspaceCall?.[2] as { __rt: { traceId: string } }).__rt.traceId
    const userTrace = (userCall?.[2] as { __rt: { traceId: string } }).__rt.traceId
    expect(userTrace).toBe(workspaceTrace)
  })

  it("clears the cached conversation list before clients hear about the message", async () => {
    conversationFindMany.mockResolvedValue([])
    invalidateConversationsCache.mockImplementation(async () => {
      expect(trigger).not.toHaveBeenCalled()
    })

    const { broadcastRealtime } = await import("@/lib/server/realtime")
    await broadcastRealtime("ws-1", { type: "message.received", payload: { conversationId: "conv-1" } })

    expect(invalidateConversationsCache).toHaveBeenCalledWith("ws-1")
    expect(trigger).toHaveBeenCalled()
  })

  it.each([
    ["marks a blocked customer's message as muted", { id: "conv-1" }, true],
    ["leaves an ordinary message audible", null, undefined],
  ])("%s", async (_name, blockedConversation, muted) => {
    conversationFindMany.mockResolvedValue([])
    conversationFindFirst.mockResolvedValue(blockedConversation)

    const { broadcastRealtime } = await import("@/lib/server/realtime")
    await broadcastRealtime("ws-1", { type: "message.received", payload: { conversationId: "conv-1" } })

    expect(conversationFindFirst.mock.calls[0][0].where).toEqual({
      id: "conv-1",
      workspaceId: "ws-1",
      blockedAt: { not: null },
    })
    expect(trigger.mock.calls.length).toBeGreaterThan(0)
    for (const call of trigger.mock.calls) expect((call[2] as { muted?: boolean }).muted).toBe(muted)
  })

  it("does not fan out non-inbox events", async () => {
    const { broadcastRealtime } = await import("@/lib/server/realtime")
    await broadcastRealtime("ws-1", { type: "deal.updated", payload: { dealId: "d1", conversationId: "conv-1" } })

    expect(conversationFindMany).not.toHaveBeenCalled()
    expect(invalidateConversationsCache).not.toHaveBeenCalled()
  })

  it("strips message payloads on the public workspace channel", async () => {
    const { toPublicChannelPayload } = await import("@/lib/server/pusher")
    expect(
      toPublicChannelPayload({
        conversationId: "c1",
        messageId: "m1",
        message: { text: "maxfiy matn" },
        contact: { phone: "+998" },
        items: [{ conversationId: "c2", message: { text: "x" } }],
      })
    ).toEqual({ conversationId: "c1", messageId: "m1", items: [{ conversationId: "c2" }] })
  })
})
