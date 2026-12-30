import { beforeEach, describe, expect, it, vi } from "vitest"

const db = vi.hoisted(() => ({ findFirst: vi.fn(), updateMany: vi.fn(), update: vi.fn() }))
const listLeadStages = vi.hoisted(() => vi.fn())

vi.mock("@/lib/server/db", () => ({
  prisma: { lead: { findFirst: db.findFirst, updateMany: db.updateMany, update: db.update } },
}))
vi.mock("@/lib/server/redis", () => ({ redis: {} }))
vi.mock("@/lib/server/lead-stages", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/lead-stages")>()),
  listLeadStages,
}))

import { openLeadBoardSlotAfter } from "@/lib/server/services/lead.repository"
import { LeadService } from "@/lib/server/services/lead.service"

const statusChangedAt = new Date("2026-12-01T00:00:00Z")

describe("lidning doskadagi joyi", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    listLeadStages.mockResolvedValue([
      { id: "stage_new", name: "Yangi lid", isConversion: false },
      { id: "stage_call", name: "Aloqa qilindi", isConversion: false },
    ])
    db.update.mockImplementation(async ({ data }) => ({ id: "lead-1", ...data }))
  })

  it("yuqori qo'shnidan pastdagi kartalarni suradi va bo'sh joyni qaytaradi", async () => {
    db.findFirst.mockResolvedValue({ id: "b", boardOrder: 4, statusChangedAt })

    await expect(
      openLeadBoardSlotAfter({ workspaceId: "ws", statusKeys: ["stage_new"], afterLeadId: "b" })
    ).resolves.toBe(5)
    const { where, data } = db.updateMany.mock.calls[0][0]
    expect(where).toMatchObject({
      workspaceId: "ws",
      status: { in: ["stage_new"] },
      OR: [
        { boardOrder: { gt: 4 } },
        { boardOrder: 4, statusChangedAt: { lt: statusChangedAt } },
        { boardOrder: 4, statusChangedAt, id: { lt: "b" } },
      ],
    })
    expect(data).toEqual({ boardOrder: { increment: 2 } })
  })

  it("boshqa ustunga ko'chgan karta tashlangan joyida, joyi aytilmasa ustun boshida turadi", async () => {
    // 1-so'rov: lidning o'zi, 2-so'rov: yuqori qo'shni
    db.findFirst
      .mockResolvedValueOnce({ status: "stage_new", ownerId: null })
      .mockResolvedValueOnce({ id: "b", boardOrder: 4, statusChangedAt })
    const service = new LeadService()

    await service.update("lead-1", "ws", { status: "stage_call" }, { afterLeadId: "b", pipelineId: "p" })
    expect(db.update.mock.lastCall?.[0].data).toMatchObject({ status: "stage_call", boardOrder: 5 })

    db.findFirst.mockResolvedValueOnce({ status: "stage_new", ownerId: null })
    await service.update("lead-1", "ws", { status: "stage_call" })
    expect(db.update.mock.lastCall?.[0].data).toMatchObject({ status: "stage_call", boardOrder: 0 })
  })

  it("ustun ichida ko'chirishda shu ustunda ko'rinadigan eski statusli lidlar ham suriladi", async () => {
    db.findFirst.mockResolvedValue({ id: "b", boardOrder: 0, statusChangedAt })

    await new LeadService().moveWithinColumn("lead-1", "ws", "NEW", { afterLeadId: "b", pipelineId: "p" })

    expect(db.updateMany.mock.calls[0][0].where.status.in).toEqual(expect.arrayContaining(["stage_new", "NEW"]))
    expect(db.updateMany.mock.lastCall?.[0]).toEqual({
      where: { id: "lead-1", workspaceId: "ws", deletedAt: null },
      data: { boardOrder: 1 },
    })
  })
})
