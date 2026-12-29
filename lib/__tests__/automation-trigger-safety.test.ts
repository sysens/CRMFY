import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  conversationFindFirst: vi.fn(),
  ruleFindMany: vi.fn(),
  messageFindFirst: vi.fn(),
  messageCount: vi.fn(),
  stageFindMany: vi.fn(),
  dealUpdateMany: vi.fn(),
  dealFindFirst: vi.fn(),
  redisSet: vi.fn(),
  runActionsSequentially: vi.fn(),
  emitEvent: vi.fn(),
  recordTimelineEvent: vi.fn(),
  queueAdd: vi.fn(),
}))

vi.mock("../server/db", () => ({
  prisma: {
    conversation: { findFirst: mocks.conversationFindFirst },
    automationRule: { findMany: mocks.ruleFindMany },
    message: { findFirst: mocks.messageFindFirst, count: mocks.messageCount },
    stage: { findMany: mocks.stageFindMany, findFirst: vi.fn() },
    deal: { updateMany: mocks.dealUpdateMany, findFirst: mocks.dealFindFirst },
  },
}))
vi.mock("../server/redis", () => ({ redis: { set: mocks.redisSet } }))
vi.mock("../server/logger", () => ({
  logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))
vi.mock("../server/queue", () => ({ createQueue: vi.fn(() => ({ add: mocks.queueAdd })) }))
vi.mock("../server/events", () => ({
  emitEvent: mocks.emitEvent,
  recordTimelineEvent: mocks.recordTimelineEvent,
  LEAD_STATUS_CHANGED_EVENT: "lead.status_changed",
}))
vi.mock("../server/automations/actions", () => ({
  runActionsSequentially: mocks.runActionsSequentially,
}))
vi.mock("../server/automations/lead-runner", () => ({
  runLeadCreatedEntityAutomations: vi.fn(),
  runLeadStatusChangedAutomations: vi.fn(),
}))

import { handleAutomationsForEvent } from "../server/automations/triggers"
import {
  applyAutomationChain,
  AUTOMATION_MAX_DEPTH,
  readAutomationDepth,
  runInAutomationChain,
} from "../server/automations/chain"

const baseDeal = {
  id: "deal-1",
  workspaceId: "ws-1",
  stageId: "stage-a2",
  pipelineId: "pipe-a",
  contactId: null,
  ownerId: "user-1",
  tags: [],
  status: "open",
  closedAt: null,
  deletedAt: null,
  stageChangedAt: new Date("2026-10-01T00:00:00.000Z"),
}

function triggerRule(overrides: Record<string, unknown> = {}) {
  return {
    id: "rule-1",
    workspaceId: "ws-1",
    pipelineId: "pipe-a",
    stageId: "stage-a3",
    kind: "trigger",
    triggerType: "message_received",
    triggerConfigJson: {},
    conditionJson: null,
    runTimingJson: null,
    enabled: true,
    actions: [],
    ...overrides,
  }
}

function messageEvent(payload: Record<string, unknown> = {}) {
  return {
    name: "message.received",
    workspaceId: "ws-1",
    entityType: "conversation" as const,
    entityId: "conv-1",
    payload: { conversationId: "conv-1", channel: "telegram", text: "salom", ...payload },
  }
}

function mockConversation(deal: Record<string, unknown> = {}) {
  mocks.conversationFindFirst.mockResolvedValue({
    id: "conv-1",
    dealId: "deal-1",
    deal: { ...baseDeal, ...deal },
    channelAccount: { provider: "telegram" },
  })
}

describe("automation trigger safety (S2)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.redisSet.mockResolvedValue("OK")
    mocks.dealUpdateMany.mockResolvedValue({ count: 1 })
    mocks.messageFindFirst.mockResolvedValue(null)
  })

  it("moves an open deal forward inside its own pipeline", async () => {
    mockConversation()
    mocks.ruleFindMany.mockResolvedValue([triggerRule()])
    mocks.stageFindMany.mockResolvedValue([
      { id: "stage-a3", pipelineId: "pipe-a", order: 3, stageType: "normal", deletedAt: null },
      { id: "stage-a2", pipelineId: "pipe-a", order: 2, stageType: "normal", deletedAt: null },
    ])

    await handleAutomationsForEvent(messageEvent())

    expect(mocks.dealUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: "deal-1", stageId: "stage-a2" }),
        data: expect.objectContaining({ stageId: "stage-a3", pipelineId: "pipe-a" }),
      })
    )
    expect(mocks.emitEvent).toHaveBeenCalledWith(expect.objectContaining({ name: "deal.stage_changed" }))
  })

  it("ignores rules scoped to another pipeline", async () => {
    mockConversation({ pipelineId: "pipe-b", stageId: "stage-b1" })
    mocks.ruleFindMany.mockResolvedValue([triggerRule()])

    await handleAutomationsForEvent(messageEvent())

    expect(mocks.stageFindMany).not.toHaveBeenCalled()
    expect(mocks.dealUpdateMany).not.toHaveBeenCalled()
  })

  it("never pulls a deal into a stage of a different pipeline (legacy rule without pipelineId)", async () => {
    mockConversation({ pipelineId: "pipe-b", stageId: "stage-b1" })
    mocks.ruleFindMany.mockResolvedValue([triggerRule({ pipelineId: null })])
    mocks.stageFindMany.mockResolvedValue([
      { id: "stage-a3", pipelineId: "pipe-a", order: 3, stageType: "normal", deletedAt: null },
      { id: "stage-b1", pipelineId: "pipe-b", order: 1, stageType: "normal", deletedAt: null },
    ])

    await handleAutomationsForEvent(messageEvent())

    expect(mocks.dealUpdateMany).not.toHaveBeenCalled()
  })

  it("does not auto-move won/lost deals", async () => {
    mockConversation({ stageId: "stage-won" })
    mocks.ruleFindMany.mockResolvedValue([triggerRule()])
    mocks.stageFindMany.mockResolvedValue([
      { id: "stage-a3", pipelineId: "pipe-a", order: 3, stageType: "normal", deletedAt: null },
      { id: "stage-won", pipelineId: "pipe-a", order: 9, stageType: "won", deletedAt: null },
    ])

    await handleAutomationsForEvent(messageEvent())
    expect(mocks.dealUpdateMany).not.toHaveBeenCalled()

    mockConversation({ status: "lost" })
    await handleAutomationsForEvent(messageEvent())
    expect(mocks.dealUpdateMany).not.toHaveBeenCalled()
  })

  it("message triggers only move deals forward", async () => {
    mockConversation({ stageId: "stage-a5" })
    mocks.ruleFindMany.mockResolvedValue([triggerRule()])
    mocks.stageFindMany.mockResolvedValue([
      { id: "stage-a3", pipelineId: "pipe-a", order: 3, stageType: "normal", deletedAt: null },
      { id: "stage-a5", pipelineId: "pipe-a", order: 5, stageType: "normal", deletedAt: null },
    ])

    await handleAutomationsForEvent(messageEvent())

    expect(mocks.dealUpdateMany).not.toHaveBeenCalled()
  })

  it("applies the message trigger channel filter (S26)", async () => {
    mockConversation()
    mocks.ruleFindMany.mockResolvedValue([
      triggerRule({ kind: "rule", triggerConfigJson: { channel: "whatsapp" } }),
    ])

    await handleAutomationsForEvent(messageEvent({ channel: "telegram" }))
    expect(mocks.runActionsSequentially).not.toHaveBeenCalled()

    await handleAutomationsForEvent(messageEvent({ channel: "whatsapp" }))
    expect(mocks.runActionsSequentially).toHaveBeenCalledTimes(1)
  })
})

describe("automation recursion guard (S3)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.redisSet.mockResolvedValue("OK")
    mocks.messageFindFirst.mockResolvedValue(null)
  })

  it("drops events that reached the max chain depth", async () => {
    await handleAutomationsForEvent(messageEvent({ automationDepth: AUTOMATION_MAX_DEPTH }))

    expect(mocks.conversationFindFirst).not.toHaveBeenCalled()
    expect(mocks.ruleFindMany).not.toHaveBeenCalled()
  })

  it("blocks re-entry of the same rule for the same deal inside an automation chain", async () => {
    mockConversation()
    mocks.ruleFindMany.mockResolvedValue([triggerRule({ kind: "rule" })])
    // SET NX: qulf allaqachon band
    mocks.redisSet.mockResolvedValue(null)

    await handleAutomationsForEvent(messageEvent({ automationDepth: 1, originRuleId: "rule-1" }))

    expect(mocks.redisSet).toHaveBeenCalledWith(
      "automation:rule-guard:rule-1:deal-1",
      "1",
      expect.objectContaining({ nx: true })
    )
    expect(mocks.runActionsSequentially).not.toHaveBeenCalled()
  })

  it("always runs user-originated (depth 0) events and marks the guard", async () => {
    mockConversation()
    mocks.ruleFindMany.mockResolvedValue([triggerRule({ kind: "rule" })])
    mocks.redisSet.mockResolvedValue(null)

    await handleAutomationsForEvent(messageEvent())

    expect(mocks.redisSet).toHaveBeenCalledWith("automation:rule-guard:rule-1:deal-1", "1", { ex: 30 })
    expect(mocks.runActionsSequentially).toHaveBeenCalledTimes(1)
  })

  it("tags events emitted inside a rule with depth + 1 and the origin rule", async () => {
    const tagged = await runInAutomationChain({ triggerPayload: { automationDepth: 1 }, ruleId: "rule-x" }, async () =>
      applyAutomationChain({ foo: "bar" })
    )
    expect(readAutomationDepth(tagged)).toBe(2)
    expect(tagged?.originRuleId).toBe("rule-x")

    const nested = await runInAutomationChain({ triggerPayload: { originRuleId: "rule-root" }, ruleId: "rule-y" }, async () =>
      applyAutomationChain(undefined)
    )
    expect(nested).toEqual({ automationDepth: 1, originRuleId: "rule-root" })

    // Zanjirdan tashqarida payload o'zgarmaydi
    const plain = { a: 1 }
    expect(applyAutomationChain(plain)).toBe(plain)
  })
})
