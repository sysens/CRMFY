import {
  CustomFieldEntityType,
  type CustomFieldEntityType as SharedCustomFieldEntityType,
} from "@/lib/shared/prisma-enums"

import {
  UNIVERSITY_SERVICE_TYPE_KEY,
} from "@/lib/service-types"

const ENTITY_SERVICE_TYPE_RULES: Partial<Record<SharedCustomFieldEntityType, string[]>> = {
  [CustomFieldEntityType.university]: [UNIVERSITY_SERVICE_TYPE_KEY],
}

export function listAllowedServiceTypeKeysForEntity(
  entityType: SharedCustomFieldEntityType
): string[] {
  const configured = ENTITY_SERVICE_TYPE_RULES[entityType]
  return configured ? [...configured] : []
}

export function isServiceTypeAllowedForEntity(params: {
  entityType: SharedCustomFieldEntityType
  serviceTypeKey: string
}): boolean {
  const allowed = listAllowedServiceTypeKeysForEntity(params.entityType)
  if (allowed.length === 0) return true
  return allowed.includes(params.serviceTypeKey)
}
