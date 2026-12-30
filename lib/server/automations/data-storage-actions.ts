import type {
  CalculateMathOperationActionConfig,
  CreateListItemActionConfig,
  GetListItemInformationActionConfig,
  UpdateListItemActionConfig,
  UpdateVariableActionConfig,
} from "./schemas"
import type { AutomationContext } from "./types"
import {
  fieldMapToJsonObject,
  parseKeyValueText,
  renderParsedFieldMap,
} from "./crm-action-utils"
import {
  mergeAutomationDetails,
  readAutomationDetails,
  recordAutomationRuntimeTimeline,
  selectRuntimeFields,
  upsertAutomationDetails,
} from "./automation-runtime-store"
import { renderAutomationTemplate } from "./templates"
import type { JsonObject } from "@/lib/shared/json"

const LIST_ENTITY_TYPE = "automation_list_item"
const VARIABLE_ENTITY_TYPE = "automation_variables"

function buildListEntityId(listKey: string, itemKey: string): string {
  return `${listKey}:${itemKey}`
}

export async function handleCreateListItemAction(
  config: CreateListItemActionConfig,
  { ctx, deal }: AutomationContext
) {
  // Kalitsiz element bitim ID'si bilan saqlanadi: o'zgartirish va o'qish robotlari ham shu kalitni qidiradi.
  const itemKey = config.itemKey ? renderAutomationTemplate(config.itemKey, deal) : deal.id
  const values = fieldMapToJsonObject(renderParsedFieldMap(parseKeyValueText(config.valuesText), deal))
  await upsertAutomationDetails({
    workspaceId: ctx.workspaceId,
    entityType: LIST_ENTITY_TYPE,
    entityId: buildListEntityId(config.listKey, itemKey),
    detailsType: config.detailsType,
    values: {
      ...values,
      listKey: config.listKey,
      itemKey,
      createdFromDealId: deal.id,
    },
    updatedByUserId: deal.ownerId,
  })

  await recordAutomationRuntimeTimeline({
    workspaceId: ctx.workspaceId,
    deal,
    type: "automation.list_item_created",
    payload: { listKey: config.listKey, itemKey },
  })
}

export async function handleUpdateListItemAction(
  config: UpdateListItemActionConfig,
  { ctx, deal }: AutomationContext
) {
  const values = fieldMapToJsonObject(renderParsedFieldMap(parseKeyValueText(config.valuesText), deal))
  await mergeAutomationDetails({
    workspaceId: ctx.workspaceId,
    entityType: LIST_ENTITY_TYPE,
    entityId: buildListEntityId(config.listKey, renderAutomationTemplate(config.itemKey, deal)),
    detailsType: config.detailsType,
    values: {
      ...values,
      listKey: config.listKey,
      itemKey: renderAutomationTemplate(config.itemKey, deal),
      updatedFromDealId: deal.id,
    },
    updatedByUserId: deal.ownerId,
  })

  await recordAutomationRuntimeTimeline({
    workspaceId: ctx.workspaceId,
    deal,
    type: "automation.list_item_updated",
    payload: { listKey: config.listKey, itemKey: renderAutomationTemplate(config.itemKey, deal) },
  })
}

export async function handleGetListItemInformationAction(
  config: GetListItemInformationActionConfig,
  { ctx, deal }: AutomationContext
) {
  const itemKey = config.itemKey ? renderAutomationTemplate(config.itemKey, deal) : deal.id
  const values = await readAutomationDetails({
    workspaceId: ctx.workspaceId,
    entityType: LIST_ENTITY_TYPE,
    entityId: buildListEntityId(config.listKey, itemKey),
    detailsType: config.detailsType,
  })
  if (!values) {
    await recordAutomationRuntimeTimeline({
      workspaceId: ctx.workspaceId,
      deal,
      type: "automation.list_item_missing",
      payload: { listKey: config.listKey, itemKey },
    })
    return
  }

  const selected = selectRuntimeFields(values, config.fields)
  await upsertAutomationDetails({
    workspaceId: ctx.workspaceId,
    entityType: "automation_runtime",
    entityId: deal.id,
    detailsType: "list_item_information",
    values: selected,
    updatedByUserId: deal.ownerId,
  })

  if (config.writeToTimeline) {
    await recordAutomationRuntimeTimeline({
      workspaceId: ctx.workspaceId,
      deal,
      type: "automation.list_item_information_collected",
      payload: { listKey: config.listKey, itemKey, fields: selected },
    })
  }
}

/** Son yoki token: "{{deal.value}}" → "5 000 UZS" → 5000. Son bo'lmasa amal xato bilan to'xtaydi. */
function readOperand(operand: string | number, deal: AutomationContext["deal"]): number {
  const text = renderAutomationTemplate(String(operand), deal).replace(/\s/g, "")
  const number = /^(-?\d+(?:\.\d+)?)[A-Za-z]*$/.exec(text)?.[1]
  if (number === undefined) throw new Error("math_operand_invalid")
  return Number(number)
}

function calculate(operation: CalculateMathOperationActionConfig["operation"], left: number, right: number): number {
  if (operation === "subtract") return left - right
  if (operation === "multiply") return left * right
  if (operation === "divide") return right === 0 ? 0 : left / right
  return left + right
}

export async function handleCalculateMathOperationAction(
  config: CalculateMathOperationActionConfig,
  { ctx, deal }: AutomationContext
) {
  const left = readOperand(config.left, deal)
  const right = readOperand(config.right, deal)
  // Natija mijoz matniga {{var.*}} orqali tushadi: 0.30000000000000004 kabi dumlar ko'rinmasin.
  const result = Number(calculate(config.operation, left, right).toFixed(6))
  const values: JsonObject = { [config.resultKey]: result }
  await mergeAutomationDetails({
    workspaceId: ctx.workspaceId,
    entityType: VARIABLE_ENTITY_TYPE,
    entityId: deal.id,
    detailsType: "default",
    values,
    updatedByUserId: deal.ownerId,
  })

  await recordAutomationRuntimeTimeline({
    workspaceId: ctx.workspaceId,
    deal,
    type: "automation.math_operation_completed",
    payload: { operation: config.operation, left, right, resultKey: config.resultKey, result },
  })
}

export async function handleUpdateVariableAction(
  config: UpdateVariableActionConfig,
  { ctx, deal }: AutomationContext
) {
  const value = typeof config.value === "string" ? renderAutomationTemplate(config.value, deal) : config.value
  await mergeAutomationDetails({
    workspaceId: ctx.workspaceId,
    entityType: VARIABLE_ENTITY_TYPE,
    entityId: deal.id,
    detailsType: "default",
    values: { [config.name]: value },
    updatedByUserId: deal.ownerId,
  })

  await recordAutomationRuntimeTimeline({
    workspaceId: ctx.workspaceId,
    deal,
    type: "automation.variable_changed",
    payload: { name: config.name, value },
  })
}
