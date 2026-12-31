import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/server/db", () => ({ prisma: {} }))

describe("buildDealBoardWhere", () => {
  it("lifecycle (won) va qidiruv shartlari bir-birini ustidan yozmaydi", async () => {
    const { buildDealBoardWhere } = await import("@/lib/server/services/deal/deal.repository")
    const where = buildDealBoardWhere({
      workspaceId: "ws",
      pipelineId: "p1",
      status: "won",
      search: "acme",
      leadSourceId: "src-1",
    })

    expect(where).toMatchObject({ workspaceId: "ws", deletedAt: null, pipelineId: "p1", leadSourceId: "src-1" })
    expect(Array.isArray(where.AND)).toBe(true)
    const and = where.AND as Array<Record<string, unknown>>
    expect(and).toHaveLength(2)
    expect(JSON.stringify(and[0])).toContain('"status":"won"')
    expect(JSON.stringify(and[1])).toContain("acme")
  })

  it("showClosed=false bo'lsa yopilgan bitimlar chiqarib tashlanadi, sana oralig'i DB filtrida", async () => {
    const { buildDealBoardWhere } = await import("@/lib/server/services/deal/deal.repository")
    const start = new Date("2026-03-01T00:00:00.000Z")
    const end = new Date("2026-03-31T23:59:59.999Z")
    const where = buildDealBoardWhere({
      workspaceId: "ws",
      showClosed: false,
      dateRange: { field: "closedAt", start, end },
    })

    const and = where.AND as Array<Record<string, unknown>>
    expect(and[0]).toHaveProperty("NOT")
    expect(and[1]).toEqual({ closedAt: { gte: start, lte: end } })
  })

  it("showClosed=true va status yo'q bo'lsa lifecycle sharti qo'shilmaydi", async () => {
    const { buildDealBoardWhere } = await import("@/lib/server/services/deal/deal.repository")
    const where = buildDealBoardWhere({ workspaceId: "ws", showClosed: true })
    expect(where.AND).toBeUndefined()
  })

  it("qidiruvdagi % va _ andoza emas, oddiy belgi", async () => {
    const { buildDealBoardWhere } = await import("@/lib/server/services/deal/deal.repository")
    const where = buildDealBoardWhere({ workspaceId: "ws", showClosed: true, search: "50%_a\\" })
    expect(where.AND).toEqual([
      { OR: expect.arrayContaining([{ title: { contains: "50\\%\\_a\\\\", mode: "insensitive" } }]) },
    ])
  })

  it("bo'shliq bilan yozilgan telefon raqamlari bo'yicha qidiriladi", async () => {
    const { buildDealBoardWhere } = await import("@/lib/server/services/deal/deal.repository")
    const where = buildDealBoardWhere({ workspaceId: "ws", showClosed: true, search: "+998 90 123 45 02" })
    expect(where.AND).toEqual([
      { OR: expect.arrayContaining([{ contact: { is: { phone: { contains: "998901234502" } } } }]) },
    ])
  })
})

describe("stage-status name heuristics", () => {
  it("'Muvaffaqiyatsiz' won emas, lost deb aniqlanadi", async () => {
    const { inferStageTypeFromName, getEffectiveDealStatus } = await import("@/lib/server/services/deal/stage-status")
    expect(inferStageTypeFromName("Muvaffaqiyatsiz")).toBe("lost")
    expect(inferStageTypeFromName("Muvaffaqiyatli")).toBe("won")
    // aniq stageType nomdan ustun
    expect(getEffectiveDealStatus("lost", "Muvaffaqiyatli")).toBe("lost")
  })

  it("xodim 'Faol' qilgan bosqich nomidagi so'z tufayli bitimni yopmaydi", async () => {
    const { buildClosedStageWhere, getEffectiveDealStatus } = await import("@/lib/server/services/deal/stage-status")
    for (const name of ["Muvaffaqiyatli suhbat", "Rad etilganlar bilan qayta aloqa", "Wonderland"]) {
      expect(getEffectiveDealStatus("normal", name)).toBe("open")
    }
    expect(buildClosedStageWhere()).toEqual({ stageType: { in: ["won", "lost"] } })
  })
})
