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

  it("CONVERTED ustuni kartalari so'ralmaydi, lekin soni haqiqiy va isConversion belgilanadi", async () => {
    listLeadStagesMock.mockResolvedValue([
      { id: "NEW", name: "Yangi lid", color: "#3b82f6", order: 1, isCustom: false },
      { id: "CONVERTED", name: "Bitimga o'tdi", color: "#8b5cf6", order: 3, isCustom: false },
    ])
    pipelineHasActiveDealsMock.mockResolvedValue(false)
    findKanbanColumnLeadsMock.mockResolvedValue([])
    countKanbanColumnLeadsMock.mockImplementation(async (query) => (query.includeConverted ? 7 : 0))

    const { LeadService } = await import("@/lib/server/services/lead.service")
    const data = await new LeadService().getKanbanData("ws_1", undefined, "pipeline_1")

    expect(findKanbanColumnLeadsMock).toHaveBeenCalledTimes(1)
    expect(data.statuses.find((status) => status.id === "CONVERTED")).toMatchObject({
      isConversion: true,
      total: 7,
      hasMore: false,
    })
  })

  it("standart ustun o'chirilsa eski statusli lidlar yo'qolmaydi va konvertatsiya ustuniga tushmaydi", async () => {
    const stage = (id: string, name: string, order: number, isConversion = false) => ({
      id,
      name,
      color: "#000000",
      order,
      isCustom: true,
      isConversion,
    })
    const stageNew = stage("stage_new", "Yangi lid", 1)
    const stageContacted = stage("stage_contacted", "Aloqa qilindi", 2)
    const stageWon = stage("stage_won", "Bitimga o'tdi", 3, true)
    const stageJunk = stage("stage_junk", "Keraksiz", 4)
    pipelineHasActiveDealsMock.mockResolvedValue(false)
    findKanbanColumnLeadsMock.mockResolvedValue([])

    const { LeadService } = await import("@/lib/server/services/lead.service")
    const statusKeysAfterDelete = async (stages: unknown[]) => {
      findKanbanColumnLeadsMock.mockClear()
      listLeadStagesMock.mockResolvedValue(stages)
      await new LeadService().getKanbanData("ws_1", undefined, "pipeline_call_center")
      return Object.fromEntries(
        findKanbanColumnLeadsMock.mock.calls.map(([query]) => [query.columnId, query.statusKeys])
      )
    }

    expect(await statusKeysAfterDelete([stageNew, stageContacted, stageWon])).toEqual({
      stage_new: ["stage_new", "NEW", "JUNK"],
      stage_contacted: ["stage_contacted", "CONTACTED"],
      stage_won: ["stage_won", "CONVERTED"],
    })
    expect(await statusKeysAfterDelete([stageNew, stageWon, stageJunk])).toEqual({
      stage_new: ["stage_new", "NEW", "CONTACTED"],
      stage_won: ["stage_won", "CONVERTED"],
      stage_junk: ["stage_junk", "JUNK"],
    })

    // Keraksiz lid ochiq "O'ylab ko'radi" ustuniga emas, "yo'qotildi" turidagi yoki nomi mos ustunga tushadi
    const stageThinking = stage("stage_thinking", "O'ylab ko'radi", 3)
    const stageClosed = { ...stage("stage_closed", "Yopildi", 5), isLost: true }
    expect(await statusKeysAfterDelete([stageNew, stageContacted, stageThinking, stageWon, stageClosed])).toMatchObject({
      stage_thinking: ["stage_thinking"],
      stage_closed: ["stage_closed", "JUNK"],
    })
    expect(await statusKeysAfterDelete([stageNew, stageContacted, stageThinking, stageWon, stageJunk])).toMatchObject({
      stage_thinking: ["stage_thinking"],
      stage_junk: ["stage_junk", "JUNK"],
    })
  })

  it("won turidagi maxsus ustun konvertatsiya ustuni, lekin undagi lidlar ko'rinadi", async () => {
    listLeadStagesMock.mockResolvedValue([
      { id: "stage_won", name: "Bitimga o'tdi", color: "#10b981", order: 3, isCustom: true, isConversion: true },
    ])
    pipelineHasActiveDealsMock.mockResolvedValue(false)
    findKanbanColumnLeadsMock.mockResolvedValue([makeLead({ status: "stage_won" })])

    const { LeadService } = await import("@/lib/server/services/lead.service")
    const data = await new LeadService().getKanbanData("ws_1", undefined, "pipeline_call_center")

    expect(data.statuses[0]).toMatchObject({ id: "stage_won", isConversion: true })
    expect(data.leads).toHaveLength(1)
  })
})
