import type { JsonObject, JsonValue } from "@/lib/shared/json"
import type { DealContext } from "./types"

type ConditionOperator = "equals" | "not_equals" | "exists" | "not_exists"

interface FieldCondition {
  field: "stageId" | "pipelineId" | "ownerId" | "contactId"
  operator: ConditionOperator
  value?: JsonValue
}

function isJsonObject(value: JsonValue | undefined): value is JsonObject {
  return Boolean(value && typeof value === "object" && !Array.isArray(value))
}

function readConditions(value: JsonValue | null | undefined, key: "all" | "any"): FieldCondition[] {
  if (!isJsonObject(value)) return []
  const rawConditions = value[key]
  if (!Array.isArray(rawConditions)) return []

  return rawConditions.flatMap((raw): FieldCondition[] => {
    if (!isJsonObject(raw)) return []
    const field = raw.field
    const operator = raw.operator
    if (
      (field === "stageId" || field === "pipelineId" || field === "ownerId" || field === "contactId") &&
      (operator === "equals" || operator === "not_equals" || operator === "exists" || operator === "not_exists")
    ) {
      return [{ field, operator, value: raw.value }]
    }
    return []
  })
}

function readDealValue(deal: DealContext, field: FieldCondition["field"]): string | null {
  switch (field) {
    case "stageId":
      return deal.stageId
    case "pipelineId":
      return deal.pipelineId
    case "ownerId":
      return deal.ownerId
    case "contactId":
      return deal.contactId
  }
}

function matchesCondition(condition: FieldCondition, deal: DealContext): boolean {
  const current = readDealValue(deal, condition.field)
  switch (condition.operator) {
    case "exists":
      return current !== null && current.length > 0
    case "not_exists":
      return current === null || current.length === 0
    case "equals":
      return String(current ?? "") === String(condition.value ?? "")
    case "not_equals":
      return String(current ?? "") !== String(condition.value ?? "")
  }
}

export function shouldRunAutomationForDeal(conditionJson: JsonValue | null | undefined, deal: DealContext): boolean {
  if (!conditionJson) return true
  const all = readConditions(conditionJson, "all")
  const any = readConditions(conditionJson, "any")

  if (all.length === 0 && any.length === 0) return true
  if (all.length > 0 && !all.every((condition) => matchesCondition(condition, deal))) return false
  if (any.length > 0 && !any.some((condition) => matchesCondition(condition, deal))) return false
  return true
}
