import { CustomFieldEntityType } from "@prisma/client"
import { prisma } from "@/lib/server/db"

const DEAL_INCLUDE = {
  pipeline: true,
  stage: true,
  contact: true,
  owner: true,
  leadSourceRef: true,
}

export async function serializeDeal(workspaceId: string, dealId: string) {
  const [deal, customFields] = await Promise.all([
    prisma.deal.findFirst({
      where: { id: dealId, workspaceId, deletedAt: null },
      include: DEAL_INCLUDE,
    }),
    prisma.customFieldValue.findMany({
      where: {
        workspaceId,
        entityType: CustomFieldEntityType.deal,
        entityId: dealId,
      },
      include: { field: true },
    })
  ])

  if (!deal) return null

  return { ...deal, customFields }
}

export async function serializeDealWithoutCustomFields(workspaceId: string, dealId: string) {
  return prisma.deal.findFirst({
    where: { id: dealId, workspaceId, deletedAt: null },
    include: DEAL_INCLUDE,
  })
}
