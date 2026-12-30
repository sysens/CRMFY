import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  ruleFindMany: vi.fn(),
  ruleFindFirst: vi.fn(),
  dealFindMany: vi.fn(),
  dealFindFirst: vi.fn(),
  conversationFindMany: vi.fn(),
  conversationFindFirst: vi.fn(),
  redisSet: vi.fn(),
  queueAdd: vi.fn(),
  runActionsSequentially: vi.fn(),
}))

vi.mock("../server/db", () => ({
  prisma: {
    automationRule: { findMany: mocks.ruleFindMany, findFirst: mocks.ruleFindFirst },
    deal: { findMany: mocks.dealFindMany, findFirst: mocks.dealFindFirst },
    conversation: { findMany: mocks.conversationFindMany, findFirst: mocks.conversationFindFirst },
  },
}))
vi.mock("../server/redis", () => ({ redis: { set: mocks.redisSet } }))
vi.mock("../server/logger", () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() } }))
vi.mock("../server/queue", () => ({ createQueue: vi.fn(() => ({ add: mocks.queueAdd })) }))
vi.mock("../server/events", () => ({
  emitEvent: vi.fn(),
  recordTimelineEvent: vi.fn(),
  LEAD_STATUS_CHANGED_EVENT: "lead.status_changed",
}))
vi.mock("../server/services/deal/deal.service", () => ({ invalidateDealCaches: vi.fn() }))
vi.mock("../server/automations/actions", () => ({ runActionsSequentially: mocks.runActionsSequentially }))
vi.mock("../server/automations/lead-runner", () => ({
  LEAD_SUPPORTED_ACTION_TYPES: new Set(),
  runLeadCreatedEntityAutomations: vi.fn(),
  runLeadStatusChangedAutomations: vi.fn(),
}))

import { enqueueDueChatTimeouts, scheduleRuleForWaitingDeals } from "../server/automations/timers"
import { handleAutomationsForEvent, processTimeBasedAutomation } from "../server/automations/triggers"

const NOW = new Date("2026-10-01T12:00:00.000Z")
const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000)

const rule = {
  id: "rule-1",
  workspaceId: "ws-1",
  pipelineId: "pipe-1",
  stageId: "stage-1",
  kind: "rule",
  enabled: true,
  conditionJson: null,
  runTimingJson: null,
  updatedAt: minutesAgo(7 * 24 * 60),
  actions: [],
}
const deal = {
  id: "deal-1",
  workspaceId: "ws-1",
  stageId: "stage-1",
  pipelineId: "pipe-1",
  contactId: null,
  ownerId: null,
  tags: [],
  status: "open",
  closedAt: null,
  deletedAt: null,
  createdAt: minutesAgo(600),
  stageChangedAt: minutesAgo(61),
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ now: NOW })
  mocks.redisSet.mockResolvedValue("OK")
  mocks.dealFindFirst.mockResolvedValue(deal)
})
afterEach(() => {
  vi.useRealTimers()
})

describe("vaqtli qoida taymerlari", () => {
  const triggerConfigJson = { stageId: "stage-1", afterMinutes: 60 }

  it("bosqichda turgan bitimlarga qolgan vaqt bo'yicha taymer qo'yadi, muddati o'tganlarni so'ramaydi", async () => {
    mocks.dealFindMany.mockResolvedValue([{ id: "deal-2", stageChangedAt: minutesAgo(45) }])

    await scheduleRuleForWaitingDeals({ ...rule, triggerConfigJson })

    expect(mocks.dealFindMany.mock.calls[0]?.[0].where).toEqual({
      workspaceId: "ws-1",
      stageId: "stage-1",
      pipelineId: "pipe-1",
      deletedAt: null,
      stageChangedAt: { gt: minutesAgo(60) },
    })
    expect(mocks.queueAdd).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ dealId: "deal-2", afterMinutes: 60, stageChangedAt: minutesAgo(45).toISOString() }),
      { delay: 15 * 60_000, maxAttempts: 3 }
    )
  })

  it("qoida keyin tahrirlangan yoki o'chirib-yoqilgan bo'lsa ham kutayotgan taymer ishlaydi", async () => {
    mocks.ruleFindFirst.mockResolvedValue({ ...rule, triggerType: "time_based", triggerConfigJson, updatedAt: NOW })
    const job = {
      workspaceId: "ws-1",
      dealId: "deal-1",
      ruleId: "rule-1",
      stageId: "stage-1",
      afterMinutes: 60,
      stageChangedAt: deal.stageChangedAt.toISOString(),
      ruleUpdatedAt: minutesAgo(61).toISOString(),
    }

    await processTimeBasedAutomation(job)
    expect(mocks.runActionsSequentially).toHaveBeenCalledTimes(1)

    // Kutish vaqti o'zgargan: eski taymer emas, yangisi ishlashi kerak
    await processTimeBasedAutomation({ ...job, afterMinutes: 30 })
    expect(mocks.runActionsSequentially).toHaveBeenCalledTimes(1)
  })
})

describe("chat javobini kutish qoidasi", () => {
  // Mijoz 16 daqiqa oldin yozgan: SLA muddati xabardan 60 daqiqa keyin
  const slaBreachAt = new Date(minutesAgo(16).getTime() + 60 * 60_000)
  const chatRule = { ...rule, triggerType: "chat_accept_timeout", triggerConfigJson: { afterMinutes: 15 } }

  it("qoidada kiritilgan daqiqa bo'yicha va har bir kutish uchun bir marta navbatga qo'yadi", async () => {
    mocks.ruleFindMany.mockResolvedValue([chatRule])
    mocks.conversationFindMany.mockResolvedValue([{ id: "conv-1", slaBreachAt }])

    await enqueueDueChatTimeouts()

    const { slaBreachAt: range } = mocks.conversationFindMany.mock.calls[0]?.[0].where
    // 15 daqiqa oldin va undan ertaroq (lekin oxirgi bir soatda) yozilgan xabarlar
    expect(range.lte).toEqual(new Date(minutesAgo(15).getTime() + 60 * 60_000))
    expect(range.gt).toEqual(new Date(minutesAgo(75).getTime() + 60 * 60_000))
    expect(mocks.queueAdd).toHaveBeenCalledWith(expect.any(String), {
      kind: "chat_timeout",
      workspaceId: "ws-1",
      ruleId: "rule-1",
      conversationId: "conv-1",
      slaBreachAt: slaBreachAt.toISOString(),
    })

    mocks.redisSet.mockResolvedValueOnce(null)
    await enqueueDueChatTimeouts()
    mocks.redisSet.mockRejectedValueOnce(new Error("redis down"))
    await enqueueDueChatTimeouts()
    expect(mocks.queueAdd).toHaveBeenCalledTimes(1)
  })

  it("hali javob berilmagan suhbat uchun ishlaydi, 60 daqiqalik SLA eventi esa qoidani ishga tushirmaydi", async () => {
    const job = {
      kind: "chat_timeout" as const,
      workspaceId: "ws-1",
      ruleId: "rule-1",
      conversationId: "conv-1",
      slaBreachAt: slaBreachAt.toISOString(),
    }
    mocks.ruleFindFirst.mockResolvedValue(chatRule)
    mocks.conversationFindFirst.mockResolvedValue({ id: "conv-1", dealId: "deal-1", deal, assignedUserId: null })

    await processTimeBasedAutomation(job)
    expect(mocks.conversationFindFirst.mock.calls[0]?.[0].where.slaBreachAt).toEqual(slaBreachAt)
    expect(mocks.runActionsSequentially).toHaveBeenCalledTimes(1)

    mocks.conversationFindFirst.mockResolvedValue(null) // javob berilgan: slaBreachAt tozalangan
    await processTimeBasedAutomation(job)

    mocks.ruleFindMany.mockResolvedValue([chatRule])
    mocks.conversationFindFirst.mockResolvedValue({ id: "conv-1", dealId: "deal-1", deal, assignedUserId: null })
    await handleAutomationsForEvent({
      name: "chat.accept_timeout",
      workspaceId: "ws-1",
      entityType: "conversation",
      entityId: "conv-1",
      payload: { conversationId: "conv-1" },
    })
    expect(mocks.runActionsSequentially).toHaveBeenCalledTimes(1)
  })
})
