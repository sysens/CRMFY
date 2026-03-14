import { prisma } from "@/lib/server/db"
import { CustomFieldEntityType } from "@/lib/shared/prisma-enums"

const DEAL_INCLUDE = {
  pipeline: true,
  stage: true,
  contact: true,
  owner: true,
  leadSourceRef: true,
  serviceType: {
    select: {
      id: true,
      key: true,
      name: true,
    },
  },
  university: {
    select: {
      id: true,
      name: true,
    },
  },
  faculty: {
    select: {
      id: true,
      name: true,
    },
  },
  program: {
    select: {
      id: true,
      name: true,
      degree: true,
    },
  },
}

export async function serializeDeal(workspaceId: string, dealId: string) {
  const [deal, customFieldValues] = await Promise.all([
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

  // Serialize custom fields with all value columns so frontend parseCustomFieldValues works
  const customFields = customFieldValues.map((cfv: (typeof customFieldValues)[number]) => ({
    id: cfv.id,
    fieldId: cfv.fieldId,
    valueString: cfv.valueString,
    valueNumber: cfv.valueNumber != null ? Number(cfv.valueNumber) : null,
    valueBool: cfv.valueBool,
    valueDate: cfv.valueDate,
    valueJson: cfv.valueJson,
    field: cfv.field,
  }))

  return { ...deal, customFields }
}

export async function serializeDealWithoutCustomFields(workspaceId: string, dealId: string) {
  return prisma.deal.findFirst({
    where: { id: dealId, workspaceId, deletedAt: null },
    include: DEAL_INCLUDE,
  })
}
