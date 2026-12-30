import { beforeEach, describe, expect, it, vi } from "vitest"

type StoredCall = {
  id: string
  status: string
  answeredAt: Date | null
  recordingUrl: string | null
  durationSeconds: number
  conversationSeconds: number
  direction?: string
  conversationId?: string | null
  contactId?: string | null
  extension?: string | null
  ownerUserId?: string | null
}

const state = vi.hoisted(() => ({
  call: null as StoredCall | null,
  messageSaved: false,
  redisKeys: new Set<string>(),
}))

const mocks = vi.hoisted(() => ({
  emitEvent: vi.fn(async () => {}),
  recordTimelineEvent: vi.fn(async () => null),
  callUpsert: vi.fn(),
}))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    utelExtensionMapping: { findFirst: vi.fn(async () => null) },
    contact: {
      findFirst: vi.fn(async () => ({ id: "contact-1" })),
      create: vi.fn(),
      updateMany: vi.fn(async () => ({ count: 0 })),
    },
    contactIdentity: { upsert: vi.fn(async () => ({})), updateMany: vi.fn() },
    conversation: {
      findUnique: vi.fn(async () => ({ id: "conv-1" })),
      upsert: vi.fn(async () => ({ id: "conv-1" })),
      update: vi.fn(async () => ({})),
    },
    message: {
      createManyAndReturn: vi.fn(async () => {
        if (state.messageSaved) return []
        state.messageSaved = true
        return [{ id: "msg-1" }]
      }),
      update: vi.fn(async () => ({ id: "msg-1" })),
    },
    call: {
      findUnique: vi.fn(async () => (state.call ? { ...state.call } : null)),
      upsert: mocks.callUpsert,
    },
  },
}))

vi.mock("@/lib/server/events", () => ({
  emitEvent: mocks.emitEvent,
  recordTimelineEvent: mocks.recordTimelineEvent,
}))
vi.mock("@/lib/server/lead-sources", () => ({ ensureLeadSource: vi.fn(async () => ({ id: "ls-1" })) }))
vi.mock("@/lib/server/realtime", () => ({
  broadcastConversationUpdated: vi.fn(async () => {}),
  broadcastRealtime: vi.fn(async () => {}),
}))
vi.mock("@/lib/server/pusher", () => ({ broadcastToUser: vi.fn(async () => {}) }))
vi.mock("@/lib/server/cache/workspace-cache", () => ({ invalidateConversationsCache: vi.fn(async () => {}) }))
vi.mock("@/lib/server/redis", () => ({
  redis: {
    set: vi.fn(async (key: string, _value: unknown, options?: { nx?: boolean }) => {
      if (options?.nx && state.redisKeys.has(key)) return null
      state.redisKeys.add(key)
      return "OK"
    }),
  },
  withRedisOperationTimeout: <T,>(operation: Promise<T>) => operation,
}))

import { Prisma } from "@prisma/client"
import { prisma } from "@/lib/server/db"
import { broadcastConversationUpdated, broadcastRealtime } from "@/lib/server/realtime"
import { persistUtelCallProjection } from "@/lib/server/utel/projection"
import { normalizeUtelCallHistoryRecord, normalizeUtelWebhookPayload } from "@/lib/server/utel/payload"
import type { UtelCallHistoryRecord, UtelWebhookData } from "@/lib/server/utel/types"

const account = {
  workspaceId: "ws-1",
  channelAccountId: "ca-1",
  defaultOwnerUserId: null,
  defaultExtension: null as string | null,
}

function liveEvent(name: UtelWebhookData["name"], extra: Record<string, unknown> = {}) {
  return normalizeUtelWebhookPayload({
    time: "12:00:00",
    data: {
      name,
      domain: "cc999.utel.uz",
      call: { id: "call-1", src: "998901112233", dst: "100", ...extra },
    } as UtelWebhookData,
  })
}

const insertedMessage = () => vi.mocked(prisma.message.createManyAndReturn).mock.calls[0]?.[0].data
const messageUpdate = () => vi.mocked(prisma.message.update).mock.lastCall?.[0].data

function historyRecord() {
  return normalizeUtelCallHistoryRecord({
    domain: "cc999.utel.uz",
    record: {
      id: 7,
      call_id: "call-1",
      date_time: "2026-05-25 10:00:00",
      src: "998901112233",
      dst: "100",
      duration: 20,
      conversation: 0,
      type: { number: 1, name: "Incoming" },
      status: { number: 2, name: "Not answered" },
    } as UtelCallHistoryRecord,
  })
}

/** Qaysi extension qaysi xodimga biriktirilgan. */
function mapExtensions(owners: Record<string, string>) {
  vi.mocked(prisma.utelExtensionMapping.findFirst).mockImplementation((async (args: {
    where: { extension: string }
  }) => (owners[args.where.extension] ? { userId: owners[args.where.extension] } : null)) as never)
}

async function persist(
  normalized: ReturnType<typeof normalizeUtelWebhookPayload>,
  historical?: boolean,
  accountOverrides: Partial<typeof account> = {},
) {
  const result = await persistUtelCallProjection({
    account: { ...account, ...accountOverrides },
    normalized,
    raw: {},
    historical,
  })
  // outcome emission is fire-and-forget — flush it
  await new Promise((resolve) => setTimeout(resolve, 0))
  return result
}

describe("Utel projection events", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mapExtensions({})
    state.call = null
    state.messageSaved = false
    state.redisKeys.clear()
    mocks.callUpsert.mockImplementation(
      async (args: { create: Record<string, unknown>; update: Record<string, unknown> }) => {
        const data = state.call ? args.update : args.create
        const previous: StoredCall = state.call ?? {
          id: "db-call-1",
          status: "ringing",
          answeredAt: null,
          recordingUrl: null,
          durationSeconds: 0,
          conversationSeconds: 0,
        }
        state.call = {
          ...previous,
          status: (data.status as string) ?? previous.status,
          answeredAt: (data.answeredAt as Date | null | undefined) ?? previous.answeredAt,
          durationSeconds: (data.durationSeconds as number | undefined) ?? previous.durationSeconds,
          conversationSeconds: (data.conversationSeconds as number | undefined) ?? previous.conversationSeconds,
          ...(Object.fromEntries(
            ["direction", "conversationId", "contactId", "extension", "ownerUserId"]
              .filter((key) => data[key] !== undefined)
              .map((key) => [key, data[key]]),
          ) as Partial<StoredCall>),
        }
        return { id: state.call.id, recordingUrl: state.call.recordingUrl }
      },
    )
  })

  it("emits call.* automation event and timeline entry once per call and never rolls status back", async () => {
    await persist(liveEvent("call_started"))
    await persist(liveEvent("dial_started"))
    await persist(liveEvent("dial_answered", { cdr: { answered_at: 1_780_000_010, conversation: 25 } }))
    expect(mocks.emitEvent).not.toHaveBeenCalled()
    expect(mocks.recordTimelineEvent).not.toHaveBeenCalled()

    await persist(liveEvent("call_ended", { cdr: { duration: 40, conversation: 25 } }))
    await persist(liveEvent("call_ended", { cdr: { duration: 40, conversation: 25 } })) // duplicate delivery
    await persist(liveEvent("dial_started")) // late, out-of-order event

    expect(mocks.emitEvent).toHaveBeenCalledTimes(1)
    expect(mocks.emitEvent).toHaveBeenCalledWith(
      expect.objectContaining({ name: "call.inbound", payload: expect.objectContaining({ status: "ended" }) }),
    )
    expect(mocks.recordTimelineEvent).toHaveBeenCalledTimes(1)
    expect(state.call?.status).toBe("ended")
    // late zero-duration event must not wipe the final durations
    expect(state.call?.durationSeconds).toBe(40)
    expect(state.call?.conversationSeconds).toBe(25)
  })

  it("emits call.missed once for an unanswered call", async () => {
    await persist(liveEvent("call_started"))
    await persist(liveEvent("dial_ended", { connected: false })) // one operator leg ended
    expect(state.call?.status).toBe("ringing")
    await persist(liveEvent("call_ended", { connected: false }))
    await persist(liveEvent("call_saved"))

    expect(mocks.emitEvent).toHaveBeenCalledTimes(1)
    expect(mocks.emitEvent).toHaveBeenCalledWith(expect.objectContaining({ name: "call.missed" }))
    expect(state.call?.status).toBe("missed")
  })

  it("does not report an unanswered outgoing call as a missed call", async () => {
    const outgoing = { src: "100", dst: "998901112233" }
    await persist(liveEvent("call_started", outgoing))
    await persist(liveEvent("call_ended", { ...outgoing, connected: false }))

    expect(state.call?.status).toBe("missed")
    expect(mocks.emitEvent).toHaveBeenCalledTimes(1)
    expect(mocks.emitEvent).toHaveBeenCalledWith(expect.objectContaining({ name: "call.outbound" }))
    expect(messageUpdate()).toMatchObject({ direction: "out", callType: "outgoing" })
    expect(prisma.conversation.update).not.toHaveBeenCalled()
  })

  it("counts one unread message for a call whose events arrive at the same time", async () => {
    await Promise.all([
      persist(liveEvent("call_started")),
      persist(liveEvent("dial_started")),
      persist(liveEvent("dial_started", { dst: "101" })),
    ])

    expect(prisma.conversation.update).toHaveBeenCalledTimes(1)
    expect(prisma.conversation.update).toHaveBeenCalledWith({
      where: { id: "conv-1", workspaceId: "ws-1" },
      data: { unreadCount: { increment: 1 }, archivedAt: null, deletedAt: null },
    })
    for (const [args] of vi.mocked(prisma.conversation.upsert).mock.calls) {
      expect(args.create.unreadCount ?? 0).toBe(0)
      expect(args.update).not.toHaveProperty("unreadCount")
    }
    expect(broadcastRealtime).toHaveBeenCalledTimes(1)
  })

  it("imports history without touching unread, assignee, order or automations", async () => {
    vi.mocked(prisma.utelExtensionMapping.findFirst).mockResolvedValueOnce({ userId: "user-1" } as never)
    vi.mocked(prisma.conversation.findUnique).mockResolvedValueOnce({
      id: "conv-1",
      lastMessageAt: new Date("2026-12-01T00:00:00Z"),
    } as never)

    await expect(persist(historyRecord(), true)).resolves.toMatchObject({ messageId: "msg-1" })

    expect(vi.mocked(prisma.conversation.upsert).mock.lastCall?.[0].update).toEqual({ contactId: "contact-1" })
    expect(prisma.conversation.update).not.toHaveBeenCalled()
    expect(mocks.emitEvent).not.toHaveBeenCalled()
    expect(mocks.recordTimelineEvent).not.toHaveBeenCalled()
    expect(broadcastRealtime).not.toHaveBeenCalled()
    expect(broadcastConversationUpdated).not.toHaveBeenCalled()
  })

  describe("operator of the call", () => {
    const answered = { extension: "100", cdr: { answered_at: 1_780_000_010, conversation: 25 } }
    const assignedTo = () => vi.mocked(prisma.conversation.upsert).mock.lastCall?.[0].update.assignedUserId

    it("does not assign the chat while phones are only ringing, but does when one answers", async () => {
      mapExtensions({ "100": "user-1" })

      await persist(liveEvent("dial_started"))
      expect(assignedTo()).toBeUndefined()

      await persist(liveEvent("dial_answered", answered))
      expect(assignedTo()).toBe("user-1")
      expect(state.call?.ownerUserId).toBe("user-1")
    })

    it("keeps the contact the operator linked to the chat", async () => {
      vi.mocked(prisma.conversation.findUnique).mockResolvedValueOnce({ contact: { id: "contact-a", deletedAt: null } } as never)
      await persist(liveEvent("dial_started"))

      expect(vi.mocked(prisma.conversation.upsert).mock.calls[0]?.[0].update.contactId).toBe("contact-a")
    })

    it("never takes a chat away from the employee who already works on it", async () => {
      mapExtensions({ "100": "user-1" })
      vi.mocked(prisma.conversation.findUnique).mockResolvedValueOnce({ id: "conv-1", assignedUserId: "user-9" } as never)

      await persist(liveEvent("dial_answered", answered))

      expect(assignedTo()).toBeUndefined()
      expect(state.call?.ownerUserId).toBe("user-1")
    })

    it("gives a missed call without a mapped operator to the owner of the default extension", async () => {
      mapExtensions({ "200": "user-2" })

      await persist(liveEvent("call_ended", { connected: false }), false, { defaultExtension: "200" })

      expect(assignedTo()).toBe("user-2")
    })

    it("ignores extension mappings of former employees", async () => {
      await persist(liveEvent("dial_answered", answered))

      expect(prisma.utelExtensionMapping.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ user: { memberships: { some: { workspaceId: "ws-1" } } } }),
        }),
      )
    })

    it("keeps the customer and chat of a transferred call whose event carries no numbers", async () => {
      await persist(liveEvent("dial_answered", answered))
      const { conversationId, contactId, direction } = state.call!

      await persist(
        normalizeUtelWebhookPayload({
          time: "12:00:00",
          data: {
            name: "call_attended_transferred",
            domain: "cc999.utel.uz",
            call_first: { id: "call-1" },
            call_second: { id: "call-2" },
          } as UtelWebhookData,
        }),
      )

      expect(contactId).toBe("contact-1")
      expect(state.call).toMatchObject({ conversationId, contactId, direction })
    })
  })

  it("stores no talk time for a call nobody answered", async () => {
    const unanswered = liveEvent("call_ended", { connected: false, cdr: { duration: 20, conversation: 0 } })
    await persist(unanswered)
    await persist(unanswered)

    expect(insertedMessage()).toMatchObject([{ callType: "missed", callDurationSeconds: null }])
    expect(messageUpdate()).toMatchObject({ callDurationSeconds: null })
  })

  it("treats a finished conversation as ended although call_ended says connected: false", async () => {
    await persist(liveEvent("call_ended", { connected: false, cdr: { duration: 110, conversation: 95 } }))

    expect(state.call?.status).toBe("ended")
    expect(insertedMessage()).toMatchObject([{ callType: "incoming", callDurationSeconds: 95 }])
  })

  describe("when the number belongs to a trashed contact", () => {
    beforeEach(() => {
      vi.mocked(prisma.contact.findFirst).mockImplementation((async (args: { where: { deletedAt: unknown } }) =>
        args.where.deletedAt === null ? null : { id: "trashed" }) as never)
    })

    it("saves a live call on a new contact and moves the Utel identity to it", async () => {
      vi.mocked(prisma.contact.create).mockResolvedValueOnce({ id: "contact-new" } as never)

      await persist(liveEvent("call_started"))

      expect(prisma.contactIdentity.upsert).toHaveBeenCalledWith(
        expect.objectContaining({ update: expect.objectContaining({ contactId: "contact-new" }) }),
      )
      expect(mocks.callUpsert.mock.lastCall?.[0].create.contactId).toBe("contact-new")
    })

    it("still saves the call when the phone is taken", async () => {
      vi.mocked(prisma.contact.create).mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError("taken", { code: "P2002", clientVersion: "test" }),
      )

      await expect(persist(liveEvent("call_started"))).resolves.toMatchObject({ callId: "db-call-1" })
      expect(mocks.callUpsert.mock.lastCall?.[0].create.contactId).toBeNull()
    })

    it("does not recreate the contact from history", async () => {
      await persist(historyRecord(), true)

      expect(prisma.contact.create).not.toHaveBeenCalled()
      expect(mocks.callUpsert.mock.lastCall?.[0].create.contactId).toBeNull()
    })
  })
})
