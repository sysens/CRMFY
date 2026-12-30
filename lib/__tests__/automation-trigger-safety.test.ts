import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  conversationFindFirst: vi.fn(),
  ruleFindMany: vi.fn(),
  messageFindFirst: vi.fn(),
  messageCount: vi.fn(),
  stageFindMany: vi.fn(),
  stageFindFirst: vi.fn(),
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
    stage: { findMany: mocks.stageFindMany, findFirst: mocks.stageFindFirst },
    deal: {
      updateMany: mocks.dealUpdateMany,
      findFirst: mocks.dealFindFirst,
    },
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
vi.mock("../server/services/deal/deal.service", () => ({ invalidateDealCaches: vi.fn() }))
vi.mock("../server/automations/actions", () => ({
  runActionsSequentially: mocks.runActionsSequentially,
}))
vi.mock("../server/automations/lead-runner", () => ({
  LEAD_SUPPORTED_ACTION_TYPES: new Set(["send_sms"]),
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
      { id: "stage-a3", pipelineId: "pipe-a", order: 3, stageType: "won", deletedAt: null },
      { id: "stage-a2", pipelineId: "pipe-a", order: 2, stageType: "normal", deletedAt: null },
    ])
    mocks.stageFindFirst.mockResolvedValue({
      id: "stage-a3",
      name: "Yutildi",
      stageType: "won",
      pipelineId: "pipe-a",
      pipeline: { orgUnitId: "org-a" },
    })
    mocks.dealFindFirst.mockResolvedValue({ stageId: "stage-a2", pipelineId: "pipe-a", status: "open" })

    await handleAutomationsForEvent(messageEvent())

    expect(mocks.dealUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: "deal-1", stageId: "stage-a2" }),
        data: expect.objectContaining({
          stageId: "stage-a3",
          pipelineId: "pipe-a",
          status: "won",
          closedAt: expect.any(Date),
          boardOrder: 0,
        }),
      })
    )
    expect(mocks.emitEvent).toHaveBeenCalledWith(expect.objectContaining({ name: "deal.stage_changed" }))
  })

  it("uses the contact's latest open deal when the chat is not linked to a deal", async () => {
    mocks.conversationFindFirst.mockResolvedValue({
      id: "conv-1",
      workspaceId: "ws-1",
      contactId: "contact-1",
      dealId: null,
      deal: null,
      channelAccount: { provider: "telegram" },
    })
    mocks.dealFindFirst.mockResolvedValue({ ...baseDeal, contactId: "contact-1" })
    mocks.ruleFindMany.mockResolvedValue([triggerRule({ kind: "rule", stageId: "stage-a2" })])

    await handleAutomationsForEvent(messageEvent())

    expect(mocks.dealFindFirst).toHaveBeenCalledWith({
      where: { workspaceId: "ws-1", contactId: "contact-1", status: "open", deletedAt: null },
      orderBy: { createdAt: "desc" },
    })
    expect(mocks.runActionsSequentially).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ deal: expect.objectContaining({ id: "deal-1" }) })
    )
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
      triggerRule({ kind: "rule", stageId: "stage-a2", triggerConfigJson: { channel: "whatsapp" } }),
    ])

    await handleAutomationsForEvent(messageEvent({ channel: "telegram" }))
    expect(mocks.runActionsSequentially).not.toHaveBeenCalled()

    await handleAutomationsForEvent(messageEvent({ channel: "whatsapp" }))
    expect(mocks.runActionsSequentially).toHaveBeenCalledTimes(1)
  })

  it("runs a column robot only for deals of that column", async () => {
    mockConversation({ stageId: "stage-a1" })
    mocks.ruleFindMany.mockResolvedValue([
      triggerRule({ id: "rule-a2", kind: "rule", stageId: "stage-a2" }),
      triggerRule({ id: "rule-any", kind: "rule", stageId: null }),
    ])

    await handleAutomationsForEvent(messageEvent())

    expect(mocks.runActionsSequentially.mock.calls.map(([, context]) => context.rule.id)).toEqual(["rule-any"])
  })

  it("gives the next robot the deal as the previous robot left it", async () => {
    mockConversation()
    mocks.dealFindFirst
      .mockResolvedValueOnce(baseDeal)
      .mockResolvedValueOnce({ ...baseDeal, stageId: "stage-a3", ownerId: "user-2", tags: ["vip"] })
    mocks.ruleFindMany.mockResolvedValue([
      triggerRule({ id: "rule-1", kind: "rule", stageId: "stage-a2" }),
      triggerRule({ id: "rule-2", kind: "rule", stageId: "stage-a2" }),
    ])

    await handleAutomationsForEvent(messageEvent())

    expect(mocks.runActionsSequentially.mock.calls.map(([, context]) => context.deal)).toEqual([
      expect.objectContaining({ ownerId: "user-1", tags: [], stageId: "stage-a2" }),
      // Bitim ko'chirilgan bo'lsa ham, ustun event paytidagidek qoladi
      expect.objectContaining({ ownerId: "user-2", tags: ["vip"], stageId: "stage-a2" }),
    ])
  })

  it.each([
    [true, new Date("2026-09-01T00:00:00.000Z")],
    [false, baseDeal.stageChangedAt],
  ])("counts the first customer message from the deal, not from the whole chat (onlyFirst=%s)", async (onlyFirst, from) => {
    mockConversation({ createdAt: new Date("2026-09-01T00:00:00.000Z") })
    mocks.dealFindFirst.mockResolvedValue(baseDeal)
    mocks.ruleFindMany.mockResolvedValue([
      triggerRule({
        kind: "rule",
        stageId: "stage-a2",
        triggerType: "first_message_received",
        triggerConfigJson: { onlyFirst },
      }),
    ])
    mocks.messageCount.mockResolvedValueOnce(1).mockResolvedValueOnce(2)

    await handleAutomationsForEvent(messageEvent())
    await handleAutomationsForEvent(messageEvent())

    expect(mocks.messageCount.mock.calls[0]?.[0].where.createdAt).toEqual({ gte: from })
    expect(mocks.runActionsSequentially).toHaveBeenCalledTimes(1)
  })

  it("still sees the first message when the next one is saved before the worker runs", async () => {
    const messages = [
      { id: "m-0", createdAt: new Date("2026-08-31T23:59:59.000Z") }, // bitimdan oldingi xabar, kech ishlangan
      { id: "m-1", createdAt: new Date("2026-10-02T10:00:00.000Z") },
      { id: "m-2", createdAt: new Date("2026-10-02T10:00:00.000Z") },
      { id: "m-3", createdAt: new Date("2026-10-02T10:00:05.000Z") },
    ]
    mockConversation({ createdAt: new Date("2026-09-01T00:00:00.000Z") })
    mocks.dealFindFirst.mockResolvedValue(baseDeal)
    mocks.ruleFindMany.mockResolvedValue([
      triggerRule({ kind: "rule", stageId: "stage-a2", triggerType: "first_message_received" }),
    ])
    mocks.messageFindFirst.mockImplementation(async ({ where }) => messages.find((message) => message.id === where.id) ?? null)
    mocks.messageCount.mockImplementation(async ({ where }) => {
      const [earlier, sameTime] = where.OR
      return messages.filter(
        ({ id, createdAt }) =>
          createdAt >= where.createdAt.gte &&
          (createdAt < earlier.createdAt.lt || (+createdAt === +sameTime.createdAt && id < sameTime.id.lt))
      ).length
    })

    for (const message of messages) await handleAutomationsForEvent(messageEvent({ messageId: message.id }))

    expect(mocks.runActionsSequentially).toHaveBeenCalledTimes(1)
    expect(mocks.runActionsSequentially.mock.calls[0]?.[1].ctx.event.payload.messageId).toBe("m-1")
  })

  it.each([
    [{ to: "100000" }, true],
    [{ from: "", to: "100000" }, true],
    [{ to: "200000" }, false],
    [{ from: null }, false],
  ])("matches the text of the form with the number of the event: %j", async (values, runs) => {
    mocks.dealFindFirst.mockResolvedValue(baseDeal)
    mocks.ruleFindMany.mockResolvedValue([
      triggerRule({
        kind: "rule",
        stageId: "stage-a2",
        triggerType: "item_field_changed",
        triggerConfigJson: { field: "valueCents", ...values },
      }),
    ])

    await handleAutomationsForEvent({
      name: "deal.field_changed",
      workspaceId: "ws-1",
      entityType: "deal",
      entityId: "deal-1",
      payload: { dealId: "deal-1", field: "valueCents", from: 50000, to: 100000 },
    })

    expect(mocks.runActionsSequentially).toHaveBeenCalledTimes(runs ? 1 : 0)
  })
})

describe("deal.created robots", () => {
  const created = (payload: Record<string, unknown> = {}) => ({
    name: "deal.created" as const,
    workspaceId: "ws-1",
    entityType: "deal" as const,
    entityId: "deal-1",
    payload: { stageId: "stage-a2", ...payload },
  })
  const ranActions = () =>
    mocks.runActionsSequentially.mock.calls.map(([actions]) => actions.map((action: { type: string }) => action.type))

  function mockRules(rules: Array<Record<string, unknown>>) {
    mocks.ruleFindMany.mockImplementation(async ({ where }: { where: { triggerType: string } }) =>
      rules.filter((rule) => rule.triggerType === where.triggerType)
    )
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.redisSet.mockResolvedValue("OK")
    mocks.dealFindFirst.mockResolvedValue({ ...baseDeal, leadId: null })
  })

  it("runs the entry robots of the column the deal was created in, except the robot that created it", async () => {
    mockRules([
      triggerRule({
        kind: "rule",
        stageId: "stage-a2",
        triggerType: "stage_entry",
        triggerConfigJson: { stageId: "stage-a2" },
        actions: [{ id: "a1", type: "copy_deal", configJson: {}, order: 0 }],
      }),
    ])

    await handleAutomationsForEvent(created())
    expect(ranActions()).toEqual([["copy_deal"]])

    await handleAutomationsForEvent(created({ ruleId: "rule-1", originRuleId: "rule-0", automationDepth: 1 }))
    await handleAutomationsForEvent(created({ originRuleId: "rule-1", automationDepth: 1 }))
    expect(ranActions()).toHaveLength(1)
  })

  it("does not repeat an any-pipeline lead_created rule on the deal of the same lead", async () => {
    mockRules([
      triggerRule({
        kind: "rule",
        pipelineId: null,
        stageId: null,
        triggerType: "lead_created",
        actions: [
          { id: "a1", type: "send_sms", configJson: {}, order: 0 },
          { id: "a2", type: "add_tag", configJson: {}, order: 1 },
        ],
      }),
    ])

    await handleAutomationsForEvent(created())
    mocks.dealFindFirst.mockResolvedValue({ ...baseDeal, leadId: "lead-1" })
    await handleAutomationsForEvent(created({ via: "lead_conversion" }))

    expect(ranActions()).toEqual([["send_sms", "add_tag"], ["add_tag"]])
  })

  it("runs the delayed and conditional parts of an any-pipeline lead_created rule on the converted deal", async () => {
    const rule = { kind: "rule", pipelineId: null, stageId: null, triggerType: "lead_created" }
    const action = (type: string, order: number) => ({ id: type, type, configJson: {}, order })
    mocks.dealFindFirst.mockResolvedValue({ ...baseDeal, leadId: "lead-1" })
    mockRules([
      triggerRule({
        ...rule,
        id: "rule-delay",
        actions: [action("send_sms", 0), action("wait_delay", 1), action("send_sms", 2)],
      }),
      triggerRule({
        ...rule,
        id: "rule-condition",
        conditionJson: { all: [{ field: "stageId", operator: "equals", value: "stage-a2" }] },
        actions: [action("send_sms", 0)],
      }),
    ])

    await handleAutomationsForEvent(created({ via: "lead_conversion" }))

    expect(ranActions()).toEqual([["wait_delay", "send_sms"], ["send_sms"]])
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
    mocks.ruleFindMany.mockResolvedValue([triggerRule({ kind: "rule", stageId: "stage-a2" })])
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
    mocks.ruleFindMany.mockResolvedValue([triggerRule({ kind: "rule", stageId: "stage-a2" })])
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
