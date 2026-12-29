import { beforeEach, describe, expect, it, vi } from "vitest"

type StoredCall = {
  id: string
  status: string
  answeredAt: Date | null
  recordingUrl: string | null
  durationSeconds: number
  conversationSeconds: number
}

const state = vi.hoisted(() => ({
  call: null as StoredCall | null,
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
    },
    contactIdentity: { upsert: vi.fn(async () => ({})), updateMany: vi.fn() },
    conversation: {
      findUnique: vi.fn(async () => ({ id: "conv-1" })),
      upsert: vi.fn(async () => ({ id: "conv-1" })),
    },
    message: {
      findUnique: vi.fn(async () => (state.call ? { id: "msg-1" } : null)),
      upsert: vi.fn(async () => ({ id: "msg-1" })),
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

import { persistUtelCallProjection } from "@/lib/server/utel/projection"
import { normalizeUtelWebhookPayload } from "@/lib/server/utel/payload"
import type { UtelWebhookData } from "@/lib/server/utel/types"

const account = { workspaceId: "ws-1", channelAccountId: "ca-1", defaultOwnerUserId: null }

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

async function persist(normalized: ReturnType<typeof normalizeUtelWebhookPayload>) {
  await persistUtelCallProjection({ account, normalized, raw: {} })
  // outcome emission is fire-and-forget — flush it
  await new Promise((resolve) => setTimeout(resolve, 0))
}

describe("Utel projection events", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    state.call = null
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
})
