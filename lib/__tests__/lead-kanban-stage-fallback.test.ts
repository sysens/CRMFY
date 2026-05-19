import { beforeEach, describe, expect, it, vi } from "vitest"

const { findKanbanLeadsMock, listLeadStagesMock } = vi.hoisted(() => ({
  findKanbanLeadsMock: vi.fn(),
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
  findKanbanLeads: findKanbanLeadsMock,
}))

describe("LeadService.getKanbanData", () => {
  beforeEach(() => {
    findKanbanLeadsMock.mockReset()
    listLeadStagesMock.mockReset()
  })

  it("selected pipeline deal stage id orqali eski webform leadlarini ustunga joylaydi", async () => {
    listLeadStagesMock.mockResolvedValue([
      {
        id: "stage_call_center_new",
        name: "Yangi lid",
        color: "#3b82f6",
        order: 1,
        isCustom: true,
      },
    ])
    findKanbanLeadsMock.mockResolvedValue([
      {
        id: "lead_1",
        workspaceId: "ws_1",
        status: "NEW",
        title: "Webhook: Test",
        name: "Test",
        tasks: [],
        internalMessages: [],
        _count: { crmDocuments: 0 },
        owner: null,
        deals: [{ stageId: "stage_call_center_new" }],
      },
    ])

    const { LeadService } = await import("@/lib/server/services/lead.service")
    const data = await new LeadService().getKanbanData("ws_1", undefined, "pipeline_call_center")

    expect(findKanbanLeadsMock).toHaveBeenCalledWith("ws_1", undefined, "pipeline_call_center")
    expect(data.leads[0]).toMatchObject({
      id: "lead_1",
      status: "stage_call_center_new",
    })
    expect(data.leads[0]).not.toHaveProperty("deals")
  })

  it("pipeline tanlanganda deal stage legacy lead statusidan ustun turadi", async () => {
    listLeadStagesMock.mockResolvedValue([
      {
        id: "NEW",
        name: "Yangi lid",
        color: "#3b82f6",
        order: 1,
        isCustom: false,
      },
      {
        id: "CONTACTED",
        name: "Aloqa qilindi",
        color: "#f59e0b",
        order: 2,
        isCustom: false,
      },
    ])
    findKanbanLeadsMock.mockResolvedValue([
      {
        id: "lead_pipeline_stage",
        workspaceId: "ws_1",
        status: "NEW",
        title: "Pipeline lead",
        name: "Test",
        tasks: [],
        internalMessages: [],
        _count: { crmDocuments: 0 },
        owner: null,
        deals: [{ stageId: "CONTACTED" }],
      },
    ])

    const { LeadService } = await import("@/lib/server/services/lead.service")
    const data = await new LeadService().getKanbanData("ws_1", undefined, "pipeline_call")

    expect(data.leads[0]).toMatchObject({
      id: "lead_pipeline_stage",
      status: "CONTACTED",
    })
  })

  it("legacy NEW statusli lidlarni pipeline'dagi birinchi mos custom stage'ga joylaydi", async () => {
    listLeadStagesMock.mockResolvedValue([
      {
        id: "stage_call_center_new",
        name: "Yangi bosqich",
        color: "#3b82f6",
        order: 1,
        isCustom: true,
      },
    ])
    findKanbanLeadsMock.mockResolvedValue([
      {
        id: "lead_legacy_new",
        workspaceId: "ws_1",
        status: "NEW",
        title: "Legacy lead",
        name: "Test",
        tasks: [],
        internalMessages: [],
        _count: { crmDocuments: 0 },
        owner: null,
        deals: [],
      },
    ])

    const { LeadService } = await import("@/lib/server/services/lead.service")
    const data = await new LeadService().getKanbanData("ws_1", undefined, "pipeline_call_center")

    expect(data.leads[0]).toMatchObject({
      id: "lead_legacy_new",
      status: "stage_call_center_new",
    })
  })
})
