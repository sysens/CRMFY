import { CustomFieldEntityType } from "@prisma/client"

import {
  UNIVERSITY_SERVICE_TYPE_KEY,
} from "@/lib/service-types"

const ENTITY_SERVICE_TYPE_RULES: Partial<Record<CustomFieldEntityType, string[]>> = {
  [CustomFieldEntityType.university]: [UNIVERSITY_SERVICE_TYPE_KEY],
}

export function listAllowedServiceTypeKeysForEntity(
  entityType: CustomFieldEntityType
): string[] {
  const configured = ENTITY_SERVICE_TYPE_RULES[entityType]
  return configured ? [...configured] : []
}

export function isServiceTypeAllowedForEntity(params: {
  entityType: CustomFieldEntityType
  serviceTypeKey: string
}): boolean {
  const allowed = listAllowedServiceTypeKeysForEntity(params.entityType)
  if (allowed.length === 0) return true
  return allowed.includes(params.serviceTypeKey)
}
