import { PrismaClientKnownRequestError } from "@prisma/client/runtime/client"
import { beforeEach, describe, expect, it, vi } from "vitest"

const leadSource = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findMany: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
}))

vi.mock("@/lib/server/db", () => ({ prisma: { leadSource } }))

import { ensureLeadSource } from "@/lib/server/lead-sources"
import { createLeadSource, findLeadSources } from "@/lib/server/services/lead-source/lead-source.repository"

const liveRow = { id: "src-1", slug: "telegram", name: "Telegram kanali", active: false, deletedAt: null }
const deletedRow = { ...liveRow, deletedAt: new Date("2026-01-01") }

describe("lid manbasi", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    leadSource.update.mockImplementation(async ({ data }: { data: object }) => ({ ...deletedRow, ...data }))
    leadSource.create.mockImplementation(async ({ data }: { data: object }) => ({ id: "src-new", ...data }))
  })

  it("kanal xabari admin bergan nom va faollikni o'zgartirmaydi", async () => {
    leadSource.findFirst.mockResolvedValue(liveRow)

    await expect(ensureLeadSource("ws-1", "telegram", "Telegram")).resolves.toEqual(liveRow)
    expect(leadSource.update).not.toHaveBeenCalled()
    expect(leadSource.create).not.toHaveBeenCalled()
  })

  it("kanal ishlatgan o'chirilgan manba nomi va faolligi o'zgarmay tiklanadi", async () => {
    leadSource.findFirst.mockResolvedValue(deletedRow)

    await ensureLeadSource("ws-1", "telegram", "Telegram")
    expect(leadSource.update).toHaveBeenCalledWith({ where: { id: "src-1", workspaceId: "ws-1" }, data: { deletedAt: null } })
  })

  it("sozlamada band slug bilan yaratish mavjud manbani qayta nomlamaydi", async () => {
    const input = { workspaceId: "ws-1", slug: "telegram", name: "Boshqa nom" }
    leadSource.findFirst.mockResolvedValue(liveRow)
    await expect(createLeadSource(input)).resolves.toBeNull()
    expect(leadSource.update).not.toHaveBeenCalled()

    // Parallel yaratish: unique indeks xatosi ham konflikt
    leadSource.findFirst.mockResolvedValue(null)
    leadSource.create.mockRejectedValueOnce(
      new PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "test" })
    )
    await expect(createLeadSource(input)).resolves.toBeNull()
  })

  it("o'chirilgan manbani sozlamadan qayta yaratsa yangi nom bilan tiklaydi", async () => {
    leadSource.findFirst.mockResolvedValue(deletedRow)

    await createLeadSource({ workspaceId: "ws-1", slug: "telegram", name: "Boshqa nom" })
    expect(leadSource.update).toHaveBeenCalledWith({
      where: { id: "src-1", workspaceId: "ws-1" },
      data: { name: "Boshqa nom", active: true, deletedAt: null },
    })
  })

  it("sonlarga o'chirilgan yozuvlar kirmaydi va lidlar ham sanaladi", async () => {
    leadSource.findMany.mockResolvedValue([])
    await findLeadSources({ workspaceId: "ws-1", includeCounts: true })

    const live = { where: { deletedAt: null } }
    expect(leadSource.findMany.mock.calls[0][0].include).toEqual({
      _count: { select: { contacts: live, deals: live, leads: live } },
    })
  })
})
