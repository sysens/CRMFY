import type { Prisma } from "@prisma/client"
import { beforeEach, describe, expect, it, vi } from "vitest"

const workspaceMemberFindManyMock = vi.fn()
const employeePresenceFindManyMock = vi.fn()
const transactionMock = vi.fn()

vi.mock("@/lib/server/db", () => ({
  prisma: {
    workspace: {
      findUnique: vi.fn(),
    },
    lead: {
      findFirst: vi.fn(),
    },
    workspaceMember: {
      findMany: workspaceMemberFindManyMock,
    },
    employeePresence: {
      findMany: employeePresenceFindManyMock,
    },
    $transaction: (callback: unknown) => transactionMock(callback),
  },
}))

describe("lead-distribution.repository", () => {
  beforeEach(() => {
    workspaceMemberFindManyMock.mockReset()
    workspaceMemberFindManyMock.mockResolvedValue([])
  })

  it("Operator taqsimotida faqat admin bo'lmagan exact custom Operator rolini qidiradi", async () => {
    const { listLeadDistributionMembers } = await import("@/lib/server/services/lead-distribution.repository")

    await listLeadDistributionMembers("ws_1", "Operator")

    expect(workspaceMemberFindManyMock).toHaveBeenCalledTimes(1)

    const args = workspaceMemberFindManyMock.mock.calls[0]?.[0] as Prisma.WorkspaceMemberFindManyArgs
    expect(args.where).toMatchObject({
      workspaceId: "ws_1",
      role: "custom",
      customRole: {
        is: {
          name: { equals: "Operator", mode: "insensitive" },
        },
      },
      user: {
        is: {
          isAdmin: false,
        },
      },
    })
    expect(args.where).not.toHaveProperty("OR")
  })

  it("brauzerini yopib ketgan (yaqinda ko'rinmagan) xodimni liniyada deb hisoblamaydi", async () => {
    employeePresenceFindManyMock.mockResolvedValue([])
    const { listOnlineLeadDistributionUserIds } = await import("@/lib/server/services/lead-distribution.repository")

    await listOnlineLeadDistributionUserIds("ws_1", ["user_1"])

    const where = employeePresenceFindManyMock.mock.calls[0]?.[0]?.where
    expect(where.status).toBe("ONLINE")
    const ageMs = Date.now() - where.updatedAt.gte.getTime()
    expect(ageMs).toBeGreaterThanOrEqual(10 * 60_000)
    expect(ageMs).toBeLessThan(11 * 60_000)
  })

  it.each([
    ["UNASSIGNED", "NEW", "org_filial"],
    ["col-contacted", "col-contacted", null],
  ])("aniq xodimga biriktirilgan %s lidni xodim ko'radigan ustunda qoldiradi: %s", async (before, after, memberOrgUnitId) => {
    const tx = {
      lead: {
        findFirst: vi.fn(async () => ({ id: "lead_1", contactId: "contact_1", status: before, ownerId: null })),
        update: vi.fn(),
      },
      contact: { updateMany: vi.fn() },
      conversation: { updateMany: vi.fn() },
      workspaceMember: { findUnique: vi.fn(async () => ({ orgUnitId: memberOrgUnitId })) },
      orgUnit: { findFirst: vi.fn(async () => ({ id: "org_root" })) },
    }
    transactionMock.mockImplementation(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx))
    const { assignLeadToUser } = await import("@/lib/server/services/lead-distribution.repository")

    await expect(
      assignLeadToUser({ workspaceId: "ws_1", leadId: "lead_1", userId: "user_1", assignedAt: new Date() })
    ).resolves.toEqual({ previousOwnerId: null, previousStatus: before, status: after })

    const data = tx.lead.update.mock.calls[0]?.[0].data
    expect(data.ownerId).toBe("user_1")
    // Lid xodimning filialiga o'tadi (bo'limsiz bo'lsa ildizga): avvalgi mas'ul bo'limida qolmaydi
    expect(data.orgUnitId).toBe(memberOrgUnitId ?? "org_root")
    expect(data.status).toBe(before === after ? undefined : after)
    expect(tx.conversation.updateMany).toHaveBeenCalledWith({
      where: { workspaceId: "ws_1", leadId: "lead_1" },
      data: { assignedUserId: "user_1" },
    })
  })
})
