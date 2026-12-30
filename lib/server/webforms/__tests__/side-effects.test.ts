import { beforeEach, describe, expect, it, vi } from "vitest"

const { emitEventOrThrow, distributeUnassignedLead, invalidateDealCaches, invalidateEntityCache, prismaMock } = vi.hoisted(() => ({
  invalidateDealCaches: vi.fn(async () => {}),
  invalidateEntityCache: vi.fn(async () => {}),
  emitEventOrThrow: vi.fn(),
  distributeUnassignedLead: vi.fn(),
  prismaMock: { outboxEvent: { findMany: vi.fn(), updateMany: vi.fn(), update: vi.fn() } },
}))

vi.mock("@/lib/server/db", () => ({ prisma: prismaMock }))
vi.mock("@/lib/server/events", () => ({ emitEvent: vi.fn(async () => {}), emitEventOrThrow }))
vi.mock("@/lib/server/realtime", () => ({ broadcastRealtime: vi.fn(async () => {}) }))
vi.mock("@/lib/server/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/server/cache", () => ({ bumpDashboardCacheVersion: vi.fn(async () => {}) }))
vi.mock("@/lib/server/db/cache", () => ({ invalidateEntityCache }))
vi.mock("@/lib/server/services/deal/deal.service", () => ({ invalidateDealCaches }))
vi.mock("@/lib/server/services/lead-distribution.service", () => ({ distributeUnassignedLead }))

import { bumpDashboardCacheVersion } from "@/lib/server/cache"
import { emitEvent } from "@/lib/server/events"
import { logger } from "@/lib/server/logger"
import { createWebformSideEffectsOutboxRecord, processOutboxEventsOnce } from "@/lib/server/outbox-events"
import { broadcastRealtime } from "@/lib/server/realtime"
import { publishWebformSideEffects, scheduleWebformSideEffects } from "@/lib/server/webforms/side-effects"

const input = {
  workspaceId: "ws_1",
  webformId: "wf_1",
  webformName: "Sayt formasi",
  pipelineId: "pipe_1",
  stageId: "stage_1",
  contactId: "contact_1",
  leadId: "lead_1",
  leadName: "Ali",
  source: "submit" as const,
  sourceLabel: "Webform" as const,
  emitFeedbackFormSubmitted: true,
}

async function process(payloadJson: unknown) {
  prismaMock.outboxEvent.findMany.mockResolvedValue([
    { id: "out_1", type: "webform.side_effects", payloadJson, attempts: 0, maxAttempts: 5 },
  ])
  const result = await processOutboxEventsOnce()
  return { result, events: emitEventOrThrow.mock.calls.map(([event]) => `${event.name}:${event.entityId}`) }
}

describe("webform outbox side effects", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    prismaMock.outboxEvent.updateMany.mockResolvedValue({ count: 1 })
    emitEventOrThrow.mockResolvedValue(undefined)
  })

  it("emits lead.created and distributes an unassigned lead when the form creates no deal", async () => {
    const record = createWebformSideEffectsOutboxRecord({ ...input, leadStatus: "UNASSIGNED", dealId: null })
    expect(record.dedupeKey).toBe("webform.side_effects:submit:lead_1")

    const { result, events } = await process(record.payloadJson)

    expect(result.processed).toBe(1)
    expect(events).toEqual(["lead.created:lead_1", "feedback_form.submitted:lead_1"])
    expect(distributeUnassignedLead).toHaveBeenCalledWith({ workspaceId: "ws_1", leadId: "lead_1" })
  })

  it("still processes rows queued before the deal became optional", async () => {
    const { leadName, ...rest } = input
    const { result, events } = await process({ ...rest, leadName, dealId: "deal_1", priority: null })

    expect(result.processed).toBe(1)
    expect(events).toEqual(["lead.created:lead_1", "deal.created:deal_1", "feedback_form.submitted:deal_1"])
    expect(invalidateDealCaches).toHaveBeenCalledWith("ws_1", ["deal_1"], ["pipe_1"])
    expect(invalidateEntityCache).toHaveBeenCalledWith("contacts", "ws_1")
    expect(distributeUnassignedLead).not.toHaveBeenCalled()
  })
})

describe("publishWebformSideEffects", () => {
  const webhookInput = {
    ...input,
    source: "webhook" as const,
    sourceLabel: "Webhook" as const,
    emitFeedbackFormSubmitted: false,
    priority: "high" as const,
  }

  beforeEach(() => {
    vi.clearAllMocks()
    emitEventOrThrow.mockResolvedValue(undefined)
    distributeUnassignedLead.mockResolvedValue(undefined)
  })

  it.each([
    ["Webform", "Web-form: Ali"],
    ["Webhook", "Webhook: Ali"],
  ] as const)("announces the deal of a %s lead as %j", async (sourceLabel, title) => {
    await publishWebformSideEffects({ ...input, sourceLabel, dealId: "deal_1" })

    expect(broadcastRealtime).toHaveBeenCalledWith("ws_1", {
      type: "deal.created",
      payload: { dealId: "deal_1", title, stageId: "stage_1", pipelineId: "pipe_1" },
    })
    expect(bumpDashboardCacheVersion).not.toHaveBeenCalled()
  })

  it("announces a webhook lead without a deal and without the feedback event", async () => {
    await publishWebformSideEffects({ ...webhookInput, leadStatus: "NEW" })

    expect(vi.mocked(broadcastRealtime).mock.calls).toEqual([
      ["ws_1", { type: "lead.created", payload: { leadId: "lead_1", name: "Ali", source: "Webhook", priority: "high" } }],
    ])
    expect(vi.mocked(emitEvent).mock.calls.map(([event]) => event)).toEqual([
      expect.objectContaining({
        name: "lead.created",
        entityId: "lead_1",
        payload: expect.objectContaining({ source: "webhook", status: "NEW", actorUserId: null }),
      }),
    ])
    expect(bumpDashboardCacheVersion).toHaveBeenCalledWith("ws_1")
    expect(invalidateDealCaches).not.toHaveBeenCalled()
    expect(distributeUnassignedLead).not.toHaveBeenCalled()
  })

  it("logs failed cache and realtime work but does not retry the events", async () => {
    invalidateEntityCache.mockRejectedValueOnce(new Error("cache down"))
    vi.mocked(broadcastRealtime).mockRejectedValueOnce("pusher down")

    await publishWebformSideEffects(webhookInput, { requireCriticalEvents: true })

    expect(emitEventOrThrow).toHaveBeenCalledTimes(1)
    expect(logger.error).toHaveBeenCalledWith(
      { webformId: "wf_1", workspaceId: "ws_1", failedCount: 2, reasons: ["cache down", "pusher down"] },
      "Webform side-effects partial failure"
    )
  })

  it("asks for a retry only when a required event is lost, after the lead is distributed", async () => {
    emitEventOrThrow.mockRejectedValue(new Error("queue down"))
    const unassigned = { ...input, leadStatus: "UNASSIGNED", dealId: "deal_1" }

    await expect(publishWebformSideEffects(unassigned, { requireCriticalEvents: true })).rejects.toThrow(
      "Webform critical side-effects failed: 3"
    )
    expect(distributeUnassignedLead).toHaveBeenCalledWith({ workspaceId: "ws_1", leadId: "lead_1" })

    vi.mocked(emitEvent).mockRejectedValueOnce(new Error("queue down"))
    await expect(publishWebformSideEffects(unassigned)).resolves.toBeUndefined()
  })

  it("keeps the lead unassigned when it cannot be distributed", async () => {
    const failure = new Error("no operators")
    distributeUnassignedLead.mockRejectedValue(failure)

    await publishWebformSideEffects({ ...webhookInput, leadStatus: "UNASSIGNED" }, { requireCriticalEvents: true })

    expect(logger.error).toHaveBeenCalledWith(
      { err: failure, workspaceId: "ws_1", leadId: "lead_1" },
      "Webform lead distribution failed; lead stays UNASSIGNED"
    )
  })

  it("never leaves an unhandled rejection when it is only scheduled", async () => {
    const failure = new Error("not ready")
    vi.mocked(broadcastRealtime).mockImplementationOnce(() => {
      throw failure
    })

    scheduleWebformSideEffects(webhookInput)

    await vi.waitFor(() =>
      expect(logger.error).toHaveBeenCalledWith(
        { err: failure, webformId: "wf_1", workspaceId: "ws_1" },
        "scheduleWebformSideEffects unexpected failure"
      )
    )
  })
})
