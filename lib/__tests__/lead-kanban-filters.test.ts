import { beforeEach, describe, expect, it, vi } from "vitest"

const { leadMock } = vi.hoisted(() => ({
  leadMock: { findMany: vi.fn(), count: vi.fn(), findFirst: vi.fn() },
}))

vi.mock("@/lib/server/db", () => ({
  prisma: { lead: leadMock, deal: { findFirst: vi.fn(async () => null) } },
}))

vi.mock("@/lib/server/lead-stages", () => ({
  listLeadStages: vi.fn(async () => [{ id: "NEW", name: "Yangi", color: "#3b82f6", order: 1, isCustom: false }]),
  normalizeLeadStageId: (value?: string | null) => value?.trim() || null,
  getWorkspaceLeadStageFilterIds: (_workspaceId: string, status?: string) => (status ? [status] : []),
}))

import { findLeads } from "@/lib/server/services/lead.repository"
import { LeadService } from "@/lib/server/services/lead.service"

const leadSearchWhere = (text: string, phoneText = text) => {
  const contains = { contains: text, mode: "insensitive" }
  const phone = { contains: phoneText }
  return {
    OR: [
      { title: contains },
      { name: contains },
      { email: contains },
      { phone },
      { contact: { is: { OR: [{ name: contains }, { email: contains }, { phone }] } } },
    ],
  }
}
const searchWhere = leadSearchWhere("Олим")

describe("LeadService.getKanbanData qidiruv va manba filtri", () => {
  beforeEach(() => {
    leadMock.findMany.mockReset().mockResolvedValue([])
    leadMock.count.mockReset().mockResolvedValue(0)
    leadMock.findFirst.mockReset().mockResolvedValue(null)
  })

  it("filtrlar egasi bo'yicha cheklov va ustun shartini saqlagan holda qo'shiladi", async () => {
    await new LeadService().getKanbanData("ws_1", "user_1", null, { q: "Олим", leadSourceId: "src_1" })

    const where = leadMock.findMany.mock.calls[0]?.[0].where
    expect(where).toMatchObject({
      workspaceId: "ws_1",
      leadSourceId: "src_1",
      OR: [{ ownerId: "user_1" }, { ownerId: null }],
    })
    expect(where.AND).toHaveLength(2)
    expect(where.AND[0]).toEqual(searchWhere)
    expect(where.AND[1].status.in).toContain("NEW")
    // Ustun soni ham xuddi shu shart bilan hisoblanadi
    expect(leadMock.count.mock.calls[0]?.[0].where).toEqual(where)
  })

  it("bitta kartani yangilash ham filtrga bo'ysunadi", async () => {
    await new LeadService().getKanbanData("ws_1", "user_1", null, { leadId: "lead_1", q: "Олим" })

    expect(leadMock.findFirst.mock.calls[0]?.[0].where).toMatchObject({
      id: "lead_1",
      OR: [{ ownerId: "user_1" }, { ownerId: null }],
      AND: [searchWhere],
    })
  })

  it("bo'shliq bilan yozilgan telefon taxtada ham, ro'yxatda ham raqamlari bo'yicha qidiriladi", async () => {
    const phoneWhere = leadSearchWhere("+998 90 123-45-67", "998901234567")

    await new LeadService().getKanbanData("ws_1", "user_1", null, { q: "+998 90 123-45-67" })
    expect(leadMock.findMany.mock.calls[0]?.[0].where.AND[0]).toEqual(phoneWhere)

    await findLeads({ workspaceId: "ws_1", q: "+998 90 123-45-67" })
    expect(leadMock.findMany.mock.lastCall?.[0].where).toMatchObject({ workspaceId: "ws_1", deletedAt: null, ...phoneWhere })
  })

  it("filtrsiz so'rovda faqat ustun sharti qoladi", async () => {
    await new LeadService().getKanbanData("ws_1")

    const where = leadMock.findMany.mock.calls[0]?.[0].where
    expect(where.AND).toHaveLength(1)
    expect(where).not.toHaveProperty("leadSourceId")
  })
})
