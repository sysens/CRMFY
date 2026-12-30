import { describe, expect, it, vi } from "vitest"

const { emitLeadStatusChanged, repository } = vi.hoisted(() => ({
  emitLeadStatusChanged: vi.fn(),
  repository: {
    findLeadDistributionWorkspace: vi.fn(async () => ({ inboxRoutingMode: "centralized", leadDistributionRequireOnline: false })),
    findUnassignedLeadForDistribution: vi.fn(async () => ({ id: "lead-1" })),
    listLeadDistributionMembers: vi.fn(async () => [{ userId: "operator-1" }]),
    assignLeadToNextAvailableMember: vi.fn(),
  },
}))

vi.mock("@/lib/server/services/lead-distribution.repository", () => repository)
vi.mock("@/lib/server/events", () => ({ emitEvent: vi.fn(), emitLeadStatusChanged, recordTimelineEvent: vi.fn() }))
vi.mock("@/lib/server/realtime", () => ({ broadcastRealtime: vi.fn() }))
vi.mock("@/lib/server/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { distributeUnassignedLead } from "@/lib/server/services/lead-distribution.service"

describe("distributeUnassignedLead", () => {
  it("announces UNASSIGNED -> NEW only when the lead was really assigned", async () => {
    repository.assignLeadToNextAvailableMember.mockResolvedValueOnce(null)
    await distributeUnassignedLead({ workspaceId: "ws-1", leadId: "lead-1" })
    expect(emitLeadStatusChanged).not.toHaveBeenCalled()

    repository.assignLeadToNextAvailableMember.mockResolvedValueOnce({
      lead: { id: "lead-1", status: "UNASSIGNED" },
      member: { userId: "operator-1" },
      status: "NEW",
    })
    await distributeUnassignedLead({ workspaceId: "ws-1", leadId: "lead-1" })
    expect(emitLeadStatusChanged).toHaveBeenCalledWith(
      expect.objectContaining({ leadId: "lead-1", fromStatus: "UNASSIGNED", toStatus: "NEW" })
    )
  })

  it("lets a robot assign an ownerless lead of any column with its own role, department and presence settings", async () => {
    repository.findLeadDistributionWorkspace.mockResolvedValue({ inboxRoutingMode: "per_user", leadDistributionRequireOnline: true })
    repository.assignLeadToNextAvailableMember.mockResolvedValue({
      lead: { id: "lead-1", status: "col-contacted" },
      member: { userId: "seller-1" },
      status: "col-contacted",
    })

    await expect(distributeUnassignedLead({ workspaceId: "ws-1", leadId: "lead-1" })).resolves.toEqual({ status: "mode_off" })
    await expect(
      distributeUnassignedLead({
        workspaceId: "ws-1",
        leadId: "lead-1",
        robot: { roleName: "Sotuvchi", orgUnitId: "unit-1", requireOnline: false },
      })
    ).resolves.toEqual({ status: "assigned", assignedUserId: "seller-1", newStatus: "col-contacted" })

    expect(repository.listLeadDistributionMembers).toHaveBeenLastCalledWith("ws-1", "Sotuvchi", "unit-1")
    expect(repository.assignLeadToNextAvailableMember).toHaveBeenLastCalledWith(
      expect.objectContaining({ roleName: "Sotuvchi", orgUnitId: "unit-1", requireOnline: false, anyStatus: true })
    )
  })
})
