import { prisma } from "../db"
import { recordTimelineEvent } from "../events"
import type { DealContext } from "./types"
import { TIMELINE_ENTITY_DEAL, toPrismaJson } from "./crm-action-utils"
import type { JsonObject, JsonValue } from "@/lib/shared/json"

type RuntimeEntityInput = {
  workspaceId: string
  entityType: string
  entityId: string
  detailsType: string
}

export function isJsonObject(value: JsonValue): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

export function selectRuntimeFields(values: JsonObject, fields: string[]): JsonObject {
  if (fields.length === 0) return values
  return fields.reduce<JsonObject>((selected, field) => {
    if (field in values) selected[field] = values[field] ?? null
    return selected
  }, {})
}

export async function upsertAutomationDetails(
  input: RuntimeEntityInput & {
    values: JsonObject
    updatedByUserId?: string | null
  }
) {
  return prisma.crmEntityDetails.upsert({
    where: {
      workspaceId_entityType_entityId_detailsType: {
        workspaceId: input.workspaceId,
        entityType: input.entityType,
        entityId: input.entityId,
        detailsType: input.detailsType,
      },
    },
    create: {
      workspaceId: input.workspaceId,
      entityType: input.entityType,
      entityId: input.entityId,
      detailsType: input.detailsType,
      valuesJson: toPrismaJson(input.values),
      updatedByUserId: input.updatedByUserId ?? undefined,
    },
    update: {
      valuesJson: toPrismaJson(input.values),
      updatedByUserId: input.updatedByUserId ?? undefined,
    },
  })
}

export async function mergeAutomationDetails(
  input: RuntimeEntityInput & {
    values: JsonObject
    updatedByUserId?: string | null
  }
) {
  const existing = await prisma.crmEntityDetails.findUnique({
    where: {
      workspaceId_entityType_entityId_detailsType: {
        workspaceId: input.workspaceId,
        entityType: input.entityType,
        entityId: input.entityId,
        detailsType: input.detailsType,
      },
    },
    select: { valuesJson: true },
  })
  const existingJson = (existing?.valuesJson ?? null) as JsonValue
  const existingValues = isJsonObject(existingJson) ? existingJson : {}
  return upsertAutomationDetails({
    ...input,
    values: { ...existingValues, ...input.values },
  })
}

export async function readAutomationDetails(input: RuntimeEntityInput): Promise<JsonObject | null> {
  const row = await prisma.crmEntityDetails.findUnique({
    where: {
      workspaceId_entityType_entityId_detailsType: {
        workspaceId: input.workspaceId,
        entityType: input.entityType,
        entityId: input.entityId,
        detailsType: input.detailsType,
      },
    },
    select: { valuesJson: true },
  })
  if (!row || !isJsonObject(row.valuesJson as JsonValue)) return null
  return row.valuesJson as JsonObject
}

export async function recordAutomationRuntimeTimeline(input: {
  workspaceId: string
  deal: DealContext
  type: string
  payload: JsonObject
}) {
  await recordTimelineEvent({
    workspaceId: input.workspaceId,
    entityType: TIMELINE_ENTITY_DEAL,
    entityId: input.deal.id,
    type: input.type,
    payload: { ...input.payload, via: "automation" },
  })
}
