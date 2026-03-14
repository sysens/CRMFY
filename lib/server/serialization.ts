import type { JsonValue } from "@prisma/client/runtime/library"
import { prisma } from "./db"
import { type CustomFieldEntityType } from "@/lib/shared/prisma-enums"

interface SerializedCustomFieldDefinition {
  id: string
  workspaceId: string
  serviceTypeId: string
  entityType: CustomFieldEntityType
  key: string
  label: string
  type: string
  optionsJson: JsonValue | null
  required: boolean
  order: number
  deletedAt: Date | null
  createdAt: Date
}

export interface SerializedCustomField {
  id: string
  workspaceId: string
  entityType: CustomFieldEntityType
  entityId: string
  fieldId: string
  valueString: string | null
  valueNumber: unknown
  valueBool: boolean | null
  valueDate: Date | null
  valueJson: JsonValue | null
  createdAt: Date
  field: SerializedCustomFieldDefinition
}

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

  const customFields = (await prisma.customFieldValue.findMany({
    where: {
      entityType,
      entityId: entity.id,
      workspaceId,
    },
    include: { field: true },
  })) as SerializedCustomField[]

  return { ...entity, customFields }
}

export async function serializeEntitiesWithCustomFields<T extends { id: string }>(
  entityType: CustomFieldEntityType,
  workspaceId: string,
  entities: T[]
): Promise<EntityWithCustomFields<T>[]> {
  if (entities.length === 0) return []

  const entityIds = entities.map((e) => e.id)

  const allCustomFieldValues = (await prisma.customFieldValue.findMany({
    where: {
      entityType,
      entityId: { in: entityIds },
      workspaceId,
    },
    include: { field: true },
  })) as SerializedCustomField[]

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
