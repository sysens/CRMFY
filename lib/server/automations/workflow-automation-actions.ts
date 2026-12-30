import type {
  CreateSpaItemActionConfig,
  DeleteSpaItemActionConfig,
  GetSpaItemInformationActionConfig,
  UpdateSpaItemActionConfig,
} from "./schemas"
import type { AutomationContext } from "./types"
import { renderAutomationTemplate } from "./templates"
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

const SPA_ENTITY_TYPE = "automation_spa_item"

function buildSpaEntityId(spaType: string, itemKey: string): string {
  return `${spaType}:${itemKey}`
}

export async function handleCreateSpaItemAction(
  config: CreateSpaItemActionConfig,
  { ctx, deal }: AutomationContext
) {
  // Kalitsiz element bitim ID'si bilan saqlanadi: tahrirlash, o'qish va o'chirish robotlari ham shu kalitni qidiradi.
  const itemKey = config.itemKey ? renderAutomationTemplate(config.itemKey, deal) : deal.id
  const customFields = fieldMapToJsonObject(renderParsedFieldMap(parseKeyValueText(config.fieldsText), deal))
  const title = renderAutomationTemplate(config.titleTemplate, deal)

  await upsertAutomationDetails({
    workspaceId: ctx.workspaceId,
    entityType: SPA_ENTITY_TYPE,
    entityId: buildSpaEntityId(config.spaType, itemKey),
    detailsType: "default",
    values: {
      ...customFields,
      spaType: config.spaType,
      itemKey,
      title,
      dealId: deal.id,
      status: "active",
    },
    updatedByUserId: deal.ownerId,
  })

  await recordAutomationRuntimeTimeline({
    workspaceId: ctx.workspaceId,
    deal,
    type: "automation.spa_item_created",
    payload: { spaType: config.spaType, itemKey, title },
  })
}

export async function handleUpdateSpaItemAction(
  config: UpdateSpaItemActionConfig,
  { ctx, deal }: AutomationContext
) {
  const customFields = fieldMapToJsonObject(renderParsedFieldMap(parseKeyValueText(config.fieldsText), deal))
  await mergeAutomationDetails({
    workspaceId: ctx.workspaceId,
    entityType: SPA_ENTITY_TYPE,
    entityId: buildSpaEntityId(config.spaType, renderAutomationTemplate(config.itemKey, deal)),
    detailsType: "default",
    values: {
      ...customFields,
      spaType: config.spaType,
      itemKey: renderAutomationTemplate(config.itemKey, deal),
      updatedFromDealId: deal.id,
    },
    updatedByUserId: deal.ownerId,
  })

  await recordAutomationRuntimeTimeline({
    workspaceId: ctx.workspaceId,
    deal,
    type: "automation.spa_item_updated",
    payload: { spaType: config.spaType, itemKey: renderAutomationTemplate(config.itemKey, deal) },
  })
}

export async function handleGetSpaItemInformationAction(
  config: GetSpaItemInformationActionConfig,
  { ctx, deal }: AutomationContext
) {
  const itemKey = config.itemKey ? renderAutomationTemplate(config.itemKey, deal) : deal.id
  const values = await readAutomationDetails({
    workspaceId: ctx.workspaceId,
    entityType: SPA_ENTITY_TYPE,
    entityId: buildSpaEntityId(config.spaType, itemKey),
    detailsType: "default",
  })
  if (!values) {
    await recordAutomationRuntimeTimeline({
      workspaceId: ctx.workspaceId,
      deal,
      type: "automation.spa_item_missing",
      payload: { spaType: config.spaType, itemKey },
    })
    return
  }

  const selected = selectRuntimeFields(values, config.fields)
  await upsertAutomationDetails({
    workspaceId: ctx.workspaceId,
    entityType: "automation_runtime",
    entityId: deal.id,
    detailsType: "spa_item_information",
    values: selected,
    updatedByUserId: deal.ownerId,
  })

  if (config.writeToTimeline) {
    await recordAutomationRuntimeTimeline({
      workspaceId: ctx.workspaceId,
      deal,
      type: "automation.spa_item_information_collected",
      payload: { spaType: config.spaType, itemKey, fields: selected },
    })
  }
}

export async function handleDeleteSpaItemAction(
  config: DeleteSpaItemActionConfig,
  { ctx, deal }: AutomationContext
) {
  await mergeAutomationDetails({
    workspaceId: ctx.workspaceId,
    entityType: SPA_ENTITY_TYPE,
    entityId: buildSpaEntityId(config.spaType, renderAutomationTemplate(config.itemKey, deal)),
    detailsType: "default",
    values: {
      status: "deleted",
      deletedAt: new Date().toISOString(),
      deletedFromDealId: deal.id,
    },
    updatedByUserId: deal.ownerId,
  })

  await recordAutomationRuntimeTimeline({
    workspaceId: ctx.workspaceId,
    deal,
    type: "automation.spa_item_deleted",
    payload: { spaType: config.spaType, itemKey: renderAutomationTemplate(config.itemKey, deal), mode: config.mode },
  })
}
