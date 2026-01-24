import { CustomFieldEntityType, Prisma } from "@prisma/client"
import { prisma } from "./db"

export type SerializedCustomField = Prisma.CustomFieldValueGetPayload<{
  include: { field: true }
}>

export type EntityWithCustomFields<T> = T & {
  customFields: SerializedCustomField[]
}

export async function serializeEntityWithCustomFields<T extends { id: string }>(
  entityType: CustomFieldEntityType,
  workspaceId: string,
  findFn: () => Promise<T | null>
): Promise<EntityWithCustomFields<T> | null> {
  const entity = await findFn()
  if (!entity) return null

  const customFields = await prisma.customFieldValue.findMany({
    where: {
      entityType,
      entityId: entity.id,
      workspaceId,
    },
    include: { field: true },
  })

  return { ...entity, customFields }
}

export async function serializeEntitiesWithCustomFields<T extends { id: string }>(
  entityType: CustomFieldEntityType,
  workspaceId: string,
  entities: T[]
): Promise<EntityWithCustomFields<T>[]> {
  if (entities.length === 0) return []

  const entityIds = entities.map((e) => e.id)

  const allCustomFieldValues = await prisma.customFieldValue.findMany({
    where: {
      entityType,
      entityId: { in: entityIds },
      workspaceId,
    },
    include: { field: true },
  })

  const customFieldsByEntityId = new Map<string, SerializedCustomField[]>()
  for (const cfv of allCustomFieldValues) {
    if (!customFieldsByEntityId.has(cfv.entityId)) {
      customFieldsByEntityId.set(cfv.entityId, [])
    }
    customFieldsByEntityId.get(cfv.entityId)!.push(cfv)
  }

  return entities.map((entity) => ({
    ...entity,
    customFields: customFieldsByEntityId.get(entity.id) || [],
  }))
}
