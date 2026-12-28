import { beforeEach, describe, expect, it, vi } from "vitest"

const {
  findKanbanColumnLeadsMock,
  countKanbanColumnLeadsMock,
  pipelineHasActiveDealsMock,
  findLeadTaskStatsMock,
  findKanbanLeadCardMock,
  listLeadStagesMock,
} = vi.hoisted(() => ({
  findKanbanColumnLeadsMock: vi.fn(),
  countKanbanColumnLeadsMock: vi.fn(),
  pipelineHasActiveDealsMock: vi.fn(),
  findLeadTaskStatsMock: vi.fn(),
  findKanbanLeadCardMock: vi.fn(),
  listLeadStagesMock: vi.fn(),
}))

vi.mock("@/lib/server/lead-stages", () => ({
  listLeadStages: listLeadStagesMock,
  normalizeLeadStageId: vi.fn((value?: string | null) => {
    const normalized = value?.trim()
    return normalized ? normalized : null
  }),
}))

vi.mock("@/lib/server/services/lead.repository", () => ({
  findKanbanColumnLeads: findKanbanColumnLeadsMock,
  countKanbanColumnLeads: countKanbanColumnLeadsMock,
  pipelineHasActiveDeals: pipelineHasActiveDealsMock,
  findLeadTaskStats: findLeadTaskStatsMock,
  findKanbanLeadCard: findKanbanLeadCardMock,
}))

function makeLead(overrides: Record<string, unknown>) {
  return {
    id: "lead_1",
    workspaceId: "ws_1",
    status: "NEW",
    title: "Lead",
    name: "Test",
    _count: { crmDocuments: 0, internalMessages: 0 },
    owner: null,
    deals: [],
    ...overrides,
  }
}

describe("LeadService.getKanbanData", () => {
  beforeEach(() => {
    findKanbanColumnLeadsMock.mockReset()
    countKanbanColumnLeadsMock.mockReset()
    pipelineHasActiveDealsMock.mockReset()
    findLeadTaskStatsMock.mockReset()
    findKanbanLeadCardMock.mockReset()
    listLeadStagesMock.mockReset()
    findLeadTaskStatsMock.mockResolvedValue(new Map())
    countKanbanColumnLeadsMock.mockResolvedValue(1)
  })

  it("selected pipeline deal stage id orqali eski webform leadlarini ustunga joylaydi", async () => {
    listLeadStagesMock.mockResolvedValue([
      { id: "stage_call_center_new", name: "Yangi lid", color: "#3b82f6", order: 1, isCustom: true },
    ])
    pipelineHasActiveDealsMock.mockResolvedValue(true)
    findKanbanColumnLeadsMock.mockResolvedValue([
      makeLead({ status: "NEW", title: "Webhook: Test", deals: [{ stageId: "stage_call_center_new" }] }),
    ])

    const { LeadService } = await import("@/lib/server/services/lead.service")
    const data = await new LeadService().getKanbanData("ws_1", undefined, "pipeline_call_center")

    expect(findKanbanColumnLeadsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: "ws_1",
        pipelineId: "pipeline_call_center",
        columnId: "stage_call_center_new",
        useDealMapping: true,
        limit: 50,
      })
    )
    expect(data.leads[0]).toMatchObject({ id: "lead_1", status: "stage_call_center_new" })
    expect(data.leads[0]).not.toHaveProperty("deals")
    expect(data.statuses[0]).toMatchObject({ id: "stage_call_center_new", total: 1, hasMore: false, nextCursor: null })
  })

  it("pipeline tanlanganda deal stage legacy lead statusidan ustun turadi (dublikatsiz)", async () => {
    listLeadStagesMock.mockResolvedValue([
      { id: "NEW", name: "Yangi lid", color: "#3b82f6", order: 1, isCustom: false },
      { id: "CONTACTED", name: "Aloqa qilindi", color: "#f59e0b", order: 2, isCustom: false },
    ])
    pipelineHasActiveDealsMock.mockResolvedValue(true)
    findKanbanColumnLeadsMock.mockResolvedValue([
      makeLead({ id: "lead_pipeline_stage", status: "NEW", deals: [{ stageId: "CONTACTED" }] }),
    ])

    const { LeadService } = await import("@/lib/server/services/lead.service")
    const data = await new LeadService().getKanbanData("ws_1", undefined, "pipeline_call")

    expect(data.leads).toHaveLength(1)
    expect(data.leads[0]).toMatchObject({ id: "lead_pipeline_stage", status: "CONTACTED" })
  })

  it("legacy NEW statusli lidlarni pipeline'dagi birinchi mos custom stage'ga joylaydi", async () => {
    listLeadStagesMock.mockResolvedValue([
      { id: "stage_call_center_new", name: "Yangi bosqich", color: "#3b82f6", order: 1, isCustom: true },
    ])
    pipelineHasActiveDealsMock.mockResolvedValue(false)
    findKanbanColumnLeadsMock.mockResolvedValue([makeLead({ id: "lead_legacy_new", status: "NEW" })])

    const { LeadService } = await import("@/lib/server/services/lead.service")
    const data = await new LeadService().getKanbanData("ws_1", undefined, "pipeline_call_center")

    const query = findKanbanColumnLeadsMock.mock.calls[0]?.[0]
    expect(query.statusKeys).toEqual(expect.arrayContaining(["stage_call_center_new", "NEW"]))
    expect(data.leads[0]).toMatchObject({ id: "lead_legacy_new", status: "stage_call_center_new" })
  })

  it("ustun sahifalanadi: limit+1 kelsa hasMore va nextCursor qaytadi", async () => {
    listLeadStagesMock.mockResolvedValue([
      { id: "NEW", name: "Yangi lid", color: "#3b82f6", order: 1, isCustom: false },
    ])
    pipelineHasActiveDealsMock.mockResolvedValue(false)
    countKanbanColumnLeadsMock.mockResolvedValue(3)
    findKanbanColumnLeadsMock.mockResolvedValue([
      makeLead({ id: "a" }),
      makeLead({ id: "b" }),
      makeLead({ id: "c" }),
    ])

    const { LeadService } = await import("@/lib/server/services/lead.service")
    const data = await new LeadService().getKanbanData("ws_1", undefined, "pipeline_1", { limit: 2 })

    expect(data.leads.map((lead) => lead.id)).toEqual(["a", "b"])
    expect(data.statuses[0]).toMatchObject({ total: 3, hasMore: true, nextCursor: "b" })
  })

  it("CONVERTED ustuni so'ralmaydi va isConversion belgilanadi", async () => {
    listLeadStagesMock.mockResolvedValue([
      { id: "NEW", name: "Yangi lid", color: "#3b82f6", order: 1, isCustom: false },
      { id: "CONVERTED", name: "Bitimga o'tdi", color: "#8b5cf6", order: 3, isCustom: false },
    ])
    pipelineHasActiveDealsMock.mockResolvedValue(false)
    findKanbanColumnLeadsMock.mockResolvedValue([])
    countKanbanColumnLeadsMock.mockResolvedValue(0)

    const { LeadService } = await import("@/lib/server/services/lead.service")
    const data = await new LeadService().getKanbanData("ws_1", undefined, "pipeline_1")

    expect(findKanbanColumnLeadsMock).toHaveBeenCalledTimes(1)
    expect(data.statuses.find((status) => status.id === "CONVERTED")).toMatchObject({ isConversion: true, total: 0 })
  })
})
