import { z } from "zod"

import { automationCatalogGroups } from "@/lib/server/automations/catalog"
import { actionConfigSchemas, triggerConfigSchemas } from "@/lib/server/automations/schemas"
import type { JsonObject, JsonValue } from "@/lib/shared/json"
import { isValidPhoneInput } from "@/lib/shared/phone"
import type { ActionType, AutomationCatalogGroupKey, AutomationRuleKind, TriggerType } from "@/lib/types/automation"

const actionTypes = Object.keys(actionConfigSchemas) as ActionType[]
const triggerTypes = Object.keys(triggerConfigSchemas) as TriggerType[]
const groupKeys: AutomationCatalogGroupKey[] = automationCatalogGroups.map((group) => group.key)

function isActionType(value: string): value is ActionType {
  return actionTypes.includes(value as ActionType)
}

function isTriggerType(value: string): value is TriggerType {
  return triggerTypes.includes(value as TriggerType)
}

function isGroupKey(value: string): value is AutomationCatalogGroupKey {
  return groupKeys.includes(value as AutomationCatalogGroupKey)
}

const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(jsonValueSchema),
    z.record(z.string(), jsonValueSchema),
  ])
)

export const jsonObjectSchema: z.ZodType<JsonObject> = z.record(z.string(), jsonValueSchema)

const automationActionPayloadSchema = z
  .object({
    type: z.custom<ActionType>((value) => typeof value === "string" && isActionType(value)),
    configJson: jsonObjectSchema.default({}),
    order: z.number().int().nonnegative().optional(),
  })
  .superRefine((action, ctx) => {
    const parsed = actionConfigSchemas[action.type].safeParse(action.configJson)
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        ctx.addIssue({
          code: "custom",
          path: ["configJson", ...issue.path],
          message: issue.message,
        })
      }
    }
    // Faqat saqlashda: eski qoidadagi xato raqam ishga tushganda tarixda sababi bilan ko'rinishi kerak
    const { phone } = action.configJson
    if (action.type === "send_sms" && typeof phone === "string" && phone.trim() && !phone.includes("{{") && !isValidPhoneInput(phone)) {
      ctx.addIssue({ code: "custom", path: ["configJson", "phone"], message: "Telefon raqami noto'g'ri" })
    }
  })

export const automationRuleMetadataSchema = z.object({
  name: z.string().trim().min(1).max(120).nullable().optional(),
  kind: z.custom<AutomationRuleKind>((value) => value === "rule" || value === "trigger").optional(),
  groupKey: z.custom<AutomationCatalogGroupKey>((value) => typeof value === "string" && isGroupKey(value)).nullable().optional(),
  sortOrder: z.number().int().min(0).optional(),
  conditionJson: jsonObjectSchema.nullable().optional(),
  runTimingJson: jsonObjectSchema.nullable().optional(),
})

export const createAutomationRulePayloadSchema = automationRuleMetadataSchema
  .extend({
    pipelineId: z.string().min(1).nullable().optional(),
    stageId: z.string().min(1).nullable().optional(),
    triggerType: z.custom<TriggerType>((value) => typeof value === "string" && isTriggerType(value)),
    triggerConfigJson: jsonObjectSchema.default({}),
    enabled: z.boolean().optional(),
    actions: z.array(automationActionPayloadSchema).default([]),
  })
  .superRefine((payload, ctx) => {
    const parsed = triggerConfigSchemas[payload.triggerType].safeParse(payload.triggerConfigJson)
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        ctx.addIssue({
          code: "custom",
          path: ["triggerConfigJson", ...issue.path],
          message: issue.message,
        })
      }
    }
  })

export const updateAutomationRulePayloadSchema = automationRuleMetadataSchema
  .extend({
    pipelineId: z.string().min(1).nullable().optional(),
    stageId: z.string().min(1).nullable().optional(),
    triggerType: z.custom<TriggerType>((value) => typeof value === "string" && isTriggerType(value)).optional(),
    triggerConfigJson: jsonObjectSchema.optional(),
    enabled: z.boolean().optional(),
    actions: z.array(automationActionPayloadSchema).optional(),
  })
  .superRefine((payload, ctx) => {
    if (!payload.triggerType && payload.triggerConfigJson) {
      ctx.addIssue({
        code: "custom",
        path: ["triggerType"],
        message: "triggerType is required when triggerConfigJson is provided",
      })
      return
    }

    if (payload.triggerType) {
      const parsed = triggerConfigSchemas[payload.triggerType].safeParse(payload.triggerConfigJson ?? {})
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          ctx.addIssue({
            code: "custom",
            path: ["triggerConfigJson", ...issue.path],
            message: issue.message,
          })
        }
      }
    }
  })
