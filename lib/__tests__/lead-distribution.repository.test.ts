import type { Prisma } from "@prisma/client"
import { beforeEach, describe, expect, it, vi } from "vitest"

const workspaceMemberFindManyMock = vi.fn()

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
  },
}))

describe("lead-distribution.repository", () => {
  beforeEach(() => {
    workspaceMemberFindManyMock.mockReset()
    workspaceMemberFindManyMock.mockResolvedValue([])
  })

  it("Operator taqsimotida custom role bilan birga Call Center bo'lim fallbacklarini ham qidiradi", async () => {
    const { listLeadDistributionMembers } = await import("@/lib/server/services/lead-distribution.repository")

    await listLeadDistributionMembers("ws_1", "Operator")

    expect(workspaceMemberFindManyMock).toHaveBeenCalledTimes(1)

    const args = workspaceMemberFindManyMock.mock.calls[0]?.[0] as Prisma.WorkspaceMemberFindManyArgs
    expect(args.where).toMatchObject({
      workspaceId: "ws_1",
      role: "custom",
      OR: [
        { customRole: { is: { name: { equals: "Operator", mode: "insensitive" } } } },
        { customRole: { is: { name: { contains: "operator", mode: "insensitive" } } } },
        { department: { is: { name: { in: ["Call Center", "CallCenter"], mode: "insensitive" } } } },
        { orgUnit: { is: { name: { in: ["Call Center", "CallCenter"], mode: "insensitive" }, isActive: true } } },
      ],
    })
  })
})
