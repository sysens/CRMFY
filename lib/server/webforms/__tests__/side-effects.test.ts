import { beforeEach, describe, expect, it, vi } from "vitest"

const { emitEventOrThrow, distributeUnassignedLead, invalidateDealCaches, invalidateEntityCache, prismaMock } = vi.hoisted(() => ({
  invalidateDealCaches: vi.fn(async () => {}),
  invalidateEntityCache: vi.fn(async () => {}),
  emitEventOrThrow: vi.fn(),
  distributeUnassignedLead: vi.fn(),
  prismaMock: { outboxEvent: { findMany: vi.fn(), updateMany: vi.fn(), update: vi.fn() } },
}))

vi.mock("@/lib/server/db", () => ({ prisma: prismaMock }))
vi.mock("@/lib/server/events", () => ({ emitEvent: vi.fn(), emitEventOrThrow }))
vi.mock("@/lib/server/realtime", () => ({ broadcastRealtime: vi.fn(async () => {}) }))
vi.mock("@/lib/server/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/server/cache", () => ({ bumpDashboardCacheVersion: vi.fn(async () => {}) }))
vi.mock("@/lib/server/db/cache", () => ({ invalidateEntityCache }))
vi.mock("@/lib/server/services/deal/deal.service", () => ({ invalidateDealCaches }))
vi.mock("@/lib/server/services/lead-distribution.service", () => ({ distributeUnassignedLead }))

import { createWebformSideEffectsOutboxRecord, processOutboxEventsOnce } from "@/lib/server/outbox-events"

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
