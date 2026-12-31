import { beforeEach, describe, expect, it, vi } from "vitest"

import type { AuthenticatedContext } from "@/lib/server/api-handler"

const mocks = vi.hoisted(() => ({
  emitEvent: vi.fn(async (_event: { name: string; payload: Record<string, unknown> }) => {}),
  tx: {
    deal: { findMany: vi.fn(), updateMany: vi.fn() },
    timelineEvent: { createMany: vi.fn() },
  },
  repo: {
    buildDealBoardWhere: vi.fn((filters: object) => filters),
    findStages: vi.fn(),
    findStage: vi.fn(),
    findStageByWorkspace: vi.fn(),
    findDealById: vi.fn(),
    findKanbanStageDeals: vi.fn(async (_params: { stageId: string }) => []),
    findKanbanAggregations: vi.fn(),
    findKanbanOverdueCounts: vi.fn(),
    findDealTaskStats: vi.fn(async () => new Map()),
    findDealExportChunkAfter: vi.fn(),
    findDealTimeline: vi.fn(),
    findStageNames: vi.fn(),
    openBoardSlotAfter: vi.fn(async () => 5),
    updateDeal: vi.fn(async (id: string) => ({ id })),
    runDealTransaction: vi.fn(),
  },
}))

vi.mock("@/lib/server/services/deal/deal.repository", async (importOriginal) => ({
  ...mocks.repo,
  KANBAN_DEAL_ORDER_BY: (await importOriginal<typeof import("@/lib/server/services/deal/deal.repository")>()).KANBAN_DEAL_ORDER_BY,
}))
vi.mock("@/lib/server/events", () => ({ emitEvent: mocks.emitEvent, recordTimelineEvent: vi.fn() }))
vi.mock("@/lib/server/audit-logger", () => ({ AuditAction: {}, createAuditLog: vi.fn() }))
vi.mock("@/lib/server/realtime", () => ({ broadcastRealtime: vi.fn() }))
vi.mock("@/lib/server/notifications", () => ({ createNotifications: vi.fn() }))
vi.mock("@/lib/server/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/server/cache", () => ({ cache: { del: vi.fn() }, invalidateDealCache: vi.fn() }))
vi.mock("@/lib/server/db/cache", () => ({
  cachedQuery: vi.fn(),
  getCacheKey: vi.fn(),
  CACHE_STRATEGIES: {},
  invalidateEntityCache: vi.fn(),
}))
vi.mock("@/lib/server/db", () => ({ prisma: {} }))
vi.mock("@/lib/server/custom-fields", () => ({ assertRequiredCustomFields: vi.fn(), upsertCustomFieldValues: vi.fn() }))
vi.mock("@/lib/server/entity-preferences", () => ({ resolveEducationPreference: vi.fn(), resolveServiceTypeContext: vi.fn() }))
vi.mock("@/lib/server/lead-sources", () => ({
  ensureLeadSource: vi.fn(),
  getLeadSourceByIdOrSlug: vi.fn(),
  slugifyLeadSource: vi.fn(),
}))
vi.mock("@/lib/server/permissions", () => ({ hasPermissionForAuth: vi.fn() }))
vi.mock("@/lib/server/pipeline-scope", () => ({
  ensureStageScope: vi.fn(async (_auth: unknown, _workspaceId: string, id: string) => ({
    value: { id, pipelineId: "p", pipeline: { orgUnitId: "ou" } },
  })),
}))
vi.mock("@/lib/server/services/deal/deal.serializer", () => ({ serializeDeal: vi.fn() }))
vi.mock("@/lib/server/services/deal/owner-eligibility", () => ({ assertMemberCanOwnEntity: vi.fn() }))
vi.mock("@/lib/server/services/org-structure", () => ({ orgStructureService: { getWorkspaceRootOrgUnitId: vi.fn() } }))
vi.mock("@/lib/server/services/analytics/workspace-time-zone", () => ({
  getWorkspaceTimeZone: vi.fn(async () => "Asia/Tashkent"),
}))

import { dealExportService } from "@/lib/server/services/deal-export.service"
import { dealManagementService } from "@/lib/server/services/deal-management.service"
import { dealService } from "@/lib/server/services/deal/deal.service"

const emitted = (name: string) =>
  mocks.emitEvent.mock.calls.map(([event]) => event).filter((event) => event.name === name).map((event) => event.payload)

beforeEach(() => vi.clearAllMocks())

describe("getKanbanBoard sanoqlari", () => {
  beforeEach(() => {
    mocks.repo.findStages.mockResolvedValue([
      { id: "new", name: "Muvaffaqiyatli suhbat", stageType: "normal" },
      { id: "won", name: "Shartnoma", stageType: "won" },
    ])
    mocks.repo.findKanbanOverdueCounts.mockResolvedValue(new Map([["new", 12]]))
    mocks.repo.findKanbanAggregations.mockImplementation(async (where: { AND?: unknown }) => [
      { stageId: where.AND ? "won" : "new", currency: "UZS", _count: { _all: where.AND ? 7 : 70 }, _sum: { valueCents: 100 } },
    ])
  })

  it("yopilganlar yashirin bo'lsa kartalari yuklanmaydi, lekin soni haqiqiy", async () => {
    const { columns } = await dealService.getKanbanBoard({ workspaceId: "ws", pipelineId: "p", showClosed: false })

    expect(columns.map((column) => [column.id, column.totalDeals, column.overdueDeals])).toEqual([
      ["new", 70, 12],
      ["won", 7, 0],
    ])
    expect(mocks.repo.findKanbanStageDeals.mock.calls.map(([params]) => params.stageId)).toEqual(["new"])
    expect(mocks.repo.findKanbanAggregations).toHaveBeenLastCalledWith({
      AND: [expect.objectContaining({ workspaceId: "ws", showClosed: true }), { stageId: { in: ["won"] } }],
    })
  })

  it("kartadagi eslatmalar soni bitim eslatmalaridan olinadi", async () => {
    const deal = { id: "d", _count: { notes: 3, crmDocuments: 1 } }
    mocks.repo.findKanbanStageDeals.mockResolvedValueOnce([deal] as never)
    const { columns } = await dealService.getKanbanBoard({ workspaceId: "ws", pipelineId: "p", showClosed: false })
    expect(columns[0].deals[0]).toMatchObject({ id: "d", mentionCount: 3 })
  })

  it("'ochiq' filtri yoki yopilganlar ko'rsatilganda qo'shimcha sanoq so'ralmaydi", async () => {
    await dealService.getKanbanBoard({ workspaceId: "ws", pipelineId: "p", showClosed: false, status: "open" })
    await dealService.getKanbanBoard({ workspaceId: "ws", pipelineId: "p", showClosed: true })

    expect(mocks.repo.findKanbanAggregations).toHaveBeenCalledTimes(2)
  })
})

describe("bosqichga ko'chirish", () => {
  it("karta tashlangan joyga yoziladi, holat o'zgarsa robotlar uchun event chiqadi", async () => {
    mocks.repo.findDealById.mockResolvedValue({ id: "d", stageId: "new", pipelineId: "p", status: "open" })
    mocks.repo.findStage.mockResolvedValue({ id: "won", name: "Shartnoma", stageType: "won", pipelineId: "p", pipeline: { orgUnitId: "ou" } })

    await dealService.moveStage("d", "ws", "won", "u", "above")

    expect(mocks.repo.openBoardSlotAfter).toHaveBeenCalledWith("ws", "won", "above")
    expect(mocks.repo.updateDeal).toHaveBeenCalledWith("d", "ws", expect.objectContaining({ boardOrder: 5, status: "won" }))
    expect(emitted("deal.field_changed")).toEqual([
      { dealId: "d", field: "status", from: "open", to: "won", actorUserId: "u", via: "manual" },
    ])
  })

  it("holat o'zgarmasa faqat bosqich eventi chiqadi", async () => {
    mocks.repo.findDealById.mockResolvedValue({ id: "d", stageId: "new", pipelineId: "p", status: "open" })
    mocks.repo.findStage.mockResolvedValue({ id: "talk", name: "Muzokara", stageType: "normal", pipelineId: "p", pipeline: { orgUnitId: "ou" } })

    await dealService.moveStage("d", "ws", "talk", "u")

    expect(mocks.emitEvent.mock.calls.map(([event]) => event.name)).toEqual(["deal.stage_changed"])
  })

  it("ommaviy ko'chirishda tartib saqlanadi va faqat holati o'zgarganlar uchun event chiqadi", async () => {
    mocks.repo.findStageByWorkspace.mockResolvedValue({ id: "won", name: "Shartnoma", stageType: "won", pipelineId: "p" })
    mocks.repo.runDealTransaction.mockImplementation(async (run: (tx: typeof mocks.tx) => unknown) => run(mocks.tx))
    mocks.tx.deal.findMany.mockResolvedValue([
      { id: "a", stageId: "new", pipelineId: "p", status: "open" },
      { id: "b", stageId: "won-2", pipelineId: "p", status: "won" },
    ])
    const auth = { user: { id: "u" }, workspace: { id: "ws" } } as unknown as AuthenticatedContext

    await dealManagementService.bulkMove(auth, ["a", "b"], "won")

    // Bitimlar doskada ko'ringan tartibda o'qiladi: teng boardOrder'da bosqichga oxirgi kelgani tepada
    expect(mocks.tx.deal.findMany.mock.calls[0][0].orderBy).toEqual([
      { boardOrder: "asc" },
      { stageChangedAt: "desc" },
      { id: "desc" },
    ])
    const [first, second] = mocks.tx.deal.updateMany.mock.calls.map(([args]) => args.data)
    expect([first.boardOrder, second.boardOrder]).toEqual([0, 0])
    expect(first.stageChangedAt.getTime()).toBeGreaterThan(second.stageChangedAt.getTime())
    expect(emitted("deal.stage_changed")).toHaveLength(2)
    expect(emitted("deal.field_changed")).toEqual([
      { dealId: "a", field: "status", from: "open", to: "won", actorUserId: "u", via: "bulk_move" },
    ])
  })
})

describe("bitim tarixi", () => {
  it("bosqich o'zgarishida id'lar yoniga bosqich nomlarini qo'shadi", async () => {
    const created = { id: "e-1", type: "deal.created", payloadJson: { stageId: "new" } }
    mocks.repo.findDealTimeline.mockResolvedValue([
      { id: "e-2", type: "deal.stage_changed", payloadJson: { fromStageId: "new", toStageId: "won" } },
      created,
    ])
    mocks.repo.findStageNames.mockResolvedValue([
      { id: "new", name: "Yangi" },
      { id: "won", name: "Shartnoma" },
    ])

    const events = await dealManagementService.getTimeline("ws", "d")

    expect(mocks.repo.findStageNames).toHaveBeenCalledWith("ws", ["new", "won"])
    expect(events[0].payloadJson).toMatchObject({ fromStageName: "Yangi", toStageName: "Shartnoma" })
    expect(events[1]).toEqual(created)
  })
})

describe("CSV eksport", () => {
  it("Excel uchun BOM bilan boshlanadi va sanani workspace vaqtida yozadi", async () => {
    mocks.repo.findDealExportChunkAfter
      .mockResolvedValueOnce([
        { id: "d", title: "Шартнома", valueCents: 100, currency: "UZS", status: "open", priority: "medium", createdAt: new Date("2026-12-28T21:00:00Z") },
      ])
      .mockResolvedValueOnce([])

    const stream = dealExportService.createCsvStream({ workspaceId: "ws", userId: "u", where: {} })
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer())

    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const text = new TextDecoder().decode(bytes)
    expect(text).toContain("Шартнома")
    expect(text).toContain("Bitim nomi")
    expect(text).toContain("Ochiq")
    expect(text).toContain("O'rta")
    expect(text).toContain("2026-12-29 02:00")
  })
})
