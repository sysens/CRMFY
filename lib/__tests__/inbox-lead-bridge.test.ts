import { beforeEach, describe, expect, it, vi } from "vitest"

const { prismaMock, distribution, emitEvent } = vi.hoisted(() => ({
  prismaMock: {
    workspace: { findUnique: vi.fn() },
    stage: { findMany: vi.fn() },
    conversation: { findUnique: vi.fn(), update: vi.fn() },
    lead: { findFirst: vi.fn(), create: vi.fn() },
    contact: { findUnique: vi.fn() },
    workspaceMember: { findUnique: vi.fn() },
    $executeRaw: vi.fn(),
    $transaction: vi.fn(),
  },
  distribution: { distributeUnassignedLead: vi.fn(), requeueLeadForDistribution: vi.fn() },
  emitEvent: vi.fn(),
}))

vi.mock("@/lib/server/db", () => ({ prisma: prismaMock }))
vi.mock("@/lib/server/events", () => ({ emitEvent }))
vi.mock("@/lib/server/realtime", () => ({ broadcastRealtime: vi.fn() }))
vi.mock("@/lib/server/lead-sources", () => ({ ensureLeadSource: vi.fn(async () => ({ id: "ls_1" })) }))
vi.mock("@/lib/server/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/server/services/lead-distribution.service", () => distribution)

import { ensureLeadForConversation } from "@/lib/server/services/inbox-lead-bridge"

type LeadRow = { id: string; status: string; ownerId: string | null; contactId: string }
type StatusFilter = { in?: string[]; notIn?: string[] }
type LeadWhere = { id?: string; contactId?: string; status?: StatusFilter; OR?: LeadWhere[] }

/** Bazadagi filtrning shu testga kerakli qismi: status va bog'lanish bo'yicha tanlash. */
function useLeads(rows: LeadRow[]) {
  const matches = (row: LeadRow, where: LeadWhere): boolean =>
    (!where.id || where.id === row.id) &&
    (!where.contactId || where.contactId === row.contactId) &&
    (!where.status?.in || where.status.in.includes(row.status)) &&
    (!where.status?.notIn || !where.status.notIn.includes(row.status)) &&
    (!where.OR || where.OR.some((item) => matches(row, item)))
  prismaMock.lead.findFirst.mockImplementation(async ({ where }: { where: LeadWhere }) =>
    rows.find((row) => matches(row, where)) ?? null
  )
}

const run = () =>
  ensureLeadForConversation({ workspaceId: "ws_1", conversationId: "conv_1", contactId: "contact_1", provider: "telegram" })

describe("ensureLeadForConversation (centralized)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    prismaMock.workspace.findUnique.mockResolvedValue({ inboxRoutingMode: "centralized" })
    prismaMock.stage.findMany.mockResolvedValue([
      { id: "stage_won", stageType: "won" },
      { id: "stage_lost", stageType: "lost" },
    ])
    prismaMock.conversation.findUnique.mockResolvedValue({ leadId: "lead_1", deal: null })
    prismaMock.contact.findUnique.mockResolvedValue({ name: "Ali", phone: null, email: null })
    prismaMock.workspaceMember.findUnique.mockResolvedValue({ id: "member_1" })
    prismaMock.lead.create.mockResolvedValue({ id: "lead_new", status: "UNASSIGNED", ownerId: null })
    prismaMock.$transaction.mockImplementation(async (work: (tx: typeof prismaMock) => unknown) => work(prismaMock))
  })

  it.each(["stage_custom_cuid", "CONTACTED", "CONVERTED", "stage_won"])(
    "%s statusidagi lid mavjud deb olinadi: yangi lid va qayta tarqatish yo'q",
    async (status) => {
      useLeads([{ id: "lead_1", status, ownerId: "user_1", contactId: "contact_1" }])

      expect(await run()).toEqual({ leadId: "lead_1", created: false, skipped: "lead_exists" })
      expect(prismaMock.lead.create).not.toHaveBeenCalled()
      expect(prismaMock.conversation.update).not.toHaveBeenCalled()
      expect(distribution.distributeUnassignedLead).not.toHaveBeenCalled()
    }
  )

  it("ochiq bitimga bog'langan suhbat o'zgarmaydi", async () => {
    prismaMock.conversation.findUnique.mockResolvedValue({ leadId: null, deal: { status: "open", deletedAt: null } })
    useLeads([])

    expect(await run()).toEqual({ leadId: null, created: false, skipped: "deal_exists" })
    expect(prismaMock.lead.create).not.toHaveBeenCalled()
  })

  it("bloklangan mijozdan lid ochilmaydi", async () => {
    prismaMock.conversation.findUnique.mockResolvedValue({ leadId: null, deal: null, blockedAt: new Date() })
    useLeads([])

    expect(await run()).toEqual({ leadId: null, created: false, skipped: "blocked" })
    expect(prismaMock.lead.create).not.toHaveBeenCalled()
    expect(prismaMock.conversation.update).not.toHaveBeenCalled()
  })

  it("yangi lid kontaktning telefoni va emaili bilan ochiladi", async () => {
    prismaMock.contact.findUnique.mockResolvedValue({ name: "Ali", phone: "+998901234567", email: "ali@example.com" })
    useLeads([])

    await run()
    expect(prismaMock.lead.create.mock.calls[0][0].data).toMatchObject({
      phone: "+998901234567",
      email: "ali@example.com",
    })
  })

  it("boshqa kanaldan yozgan mijozning ochiq lidi suhbatga bog'lanadi", async () => {
    prismaMock.conversation.findUnique.mockResolvedValue({ leadId: null, deal: null })
    useLeads([
      { id: "lead_converted", status: "CONVERTED", ownerId: "user_1", contactId: "contact_1" },
      { id: "lead_open", status: "stage_custom_cuid", ownerId: "user_2", contactId: "contact_1" },
    ])

    expect((await run()).leadId).toBe("lead_open")
    expect(prismaMock.conversation.update).toHaveBeenCalledWith({
      where: { id: "conv_1" },
      data: { leadId: "lead_open" },
    })
  })

  it.each(["JUNK", "stage_lost"])("%s lid yopiq: yangi lid yaratiladi va tarqatiladi", async (status) => {
    useLeads([{ id: "lead_1", status, ownerId: "user_1", contactId: "contact_1" }])

    expect(await run()).toEqual({ leadId: "lead_new", created: true, skipped: null })
    expect(emitEvent).toHaveBeenCalledWith(expect.objectContaining({ name: "lead.created", entityId: "lead_new" }))
    expect(distribution.distributeUnassignedLead).toHaveBeenCalledWith({ workspaceId: "ws_1", leadId: "lead_new" })
  })
})
