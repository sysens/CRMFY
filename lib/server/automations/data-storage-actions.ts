import { randomUUID } from "crypto"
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

function buildGeneratedItemKey(): string {
  return randomUUID()
}

export async function handleCreateListItemAction(
  config: CreateListItemActionConfig,
  { ctx, deal }: AutomationContext
) {
  const itemKey = config.itemKey ? renderAutomationTemplate(config.itemKey, deal) : buildGeneratedItemKey()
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

function calculate(config: CalculateMathOperationActionConfig): number {
  if (config.operation === "subtract") return config.left - config.right
  if (config.operation === "multiply") return config.left * config.right
  if (config.operation === "divide") return config.right === 0 ? 0 : config.left / config.right
  return config.left + config.right
}

export async function handleCalculateMathOperationAction(
  config: CalculateMathOperationActionConfig,
  { ctx, deal }: AutomationContext
) {
  const result = calculate(config)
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
    payload: { operation: config.operation, left: config.left, right: config.right, resultKey: config.resultKey, result },
  })
}

export async function handleUpdateVariableAction(
  config: UpdateVariableActionConfig,
  { ctx, deal }: AutomationContext
) {
  await mergeAutomationDetails({
    workspaceId: ctx.workspaceId,
    entityType: VARIABLE_ENTITY_TYPE,
    entityId: deal.id,
    detailsType: "default",
    values: { [config.name]: config.value },
    updatedByUserId: deal.ownerId,
  })

  await recordAutomationRuntimeTimeline({
    workspaceId: ctx.workspaceId,
    deal,
    type: "automation.variable_changed",
    payload: { name: config.name, value: config.value },
  })
}
