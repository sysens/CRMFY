import { prisma } from "./db"
import { Role } from "@/lib/shared/workspace-role"

export async function distributeLead(workspaceId: string, dealId: string) {
  // Find all eligible members (agents) in the workspace
  const eligibleMembers = await prisma.workspaceMember.findMany({
    where: {
      workspaceId,
      role: { in: [Role.custom] },
    },
    orderBy: {
      // Never assigned first, then the one who was assigned a lead longest ago
      lastAssignedAt: { sort: "asc", nulls: "first" },
    },
    include: {
      user: true,
    },
  })

  if (eligibleMembers.length === 0) return null

  const selectedMember = eligibleMembers[0]

  // Assign the deal to the selected member
  await prisma.deal.update({
    where: { id: dealId },
    data: {
      ownerId: selectedMember.userId,
    },
  })

  // Update the member's lastAssignedAt timestamp
  await prisma.workspaceMember.update({
    where: { id: selectedMember.id },
    data: {
      lastAssignedAt: new Date(),
    },
  })

  return selectedMember.user
}
