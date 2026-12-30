import { randomBytes, randomUUID } from "crypto"
import { bumpDashboardCacheVersion } from "../cache"
import { prisma } from "../db"
import { emitEvent } from "../events"
import { broadcastRealtime } from "../realtime"
import { getWorkspaceDefaultCurrency } from "../services/analytics/workspace-time-zone"
import { DealStatus } from "@/lib/server/services/deal/deal.enums"
import { softDeleteDealCascade } from "@/lib/server/services/deal/deal.repository"
import { invalidateDealCaches } from "@/lib/server/services/deal/deal.service"
import {
  announceCreatedLead,
  findDealForCopy,
  resolveNewDealTarget,
  resolveNewItemOwnerId,
} from "./recurring-sales-actions"
import type {
  CreateCrmItemActionConfig,
  CreateQrCodeActionConfig,
  DeleteGenericCrmItemActionConfig,
  GenerateCodeActionConfig,
  GetCrmItemInformationActionConfig,
  GetEmployeeInformationActionConfig,
} from "./schemas"
import type { AutomationContext, DealContext } from "./types"
import {
  fieldMapToJsonObject,
  parseKeyValueText,
  renderParsedFieldMap,
} from "./crm-action-utils"
import {
  mergeAutomationDetails,
  recordAutomationRuntimeTimeline,
  selectRuntimeFields,
  upsertAutomationDetails,
} from "./automation-runtime-store"
import { publicQrCodeUrl, QR_ENTITY_TYPE } from "./qr-code"
import { renderAutomationTemplate } from "./templates"
import type { JsonObject } from "@/lib/shared/json"

const VARIABLE_ENTITY_TYPE = "automation_variables"

function generateToken(prefix: string, length = 12): string {
  const normalizedPrefix = prefix.trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 16) || "CRM"
  return `${normalizedPrefix}-${randomUUID().replace(/-/g, "").slice(0, length)}`
}

function generateCode(config: GenerateCodeActionConfig): string {
  const alphabet = config.alphabet === "numeric"
    ? "0123456789"
    : "0123456789ABCDEFGHJKLMNPQRSTUVWXYZ"
  const bytes = randomBytes(config.length)
  const value = Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("")
  return config.codePrefix ? `${config.codePrefix}${value}` : value
}

function scalarString(value: string | number | boolean | null | undefined): string | undefined {
  if (typeof value === "string" && value.length > 0) return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  return undefined
}

function scalarNumber(value: string | number | boolean | null | undefined): number | undefined {
  const numberValue = typeof value === "number" ? value : Number(value)
  return Number.isFinite(numberValue) ? Math.trunc(numberValue) : undefined
}

export async function handleCreateQrCodeAction(
  config: CreateQrCodeActionConfig,
  { ctx, deal }: AutomationContext
) {
  const qrCodeId = generateToken(config.codePrefix ?? "CRM")
  const label = renderAutomationTemplate(config.labelTemplate, deal)
  const qrCode = await upsertAutomationDetails({
    workspaceId: ctx.workspaceId,
    entityType: QR_ENTITY_TYPE,
    entityId: qrCodeId,
    detailsType: "default",
    values: {
      qrCodeId,
      label,
      purpose: config.purpose,
      dealId: deal.id,
      usedAt: null,
    },
    updatedByUserId: deal.ownerId,
  })

  await recordAutomationRuntimeTimeline({
    workspaceId: ctx.workspaceId,
    deal,
    type: "automation.qr_code_created",
    payload: { qrCodeId, name: label, purpose: config.purpose, publicUrl: `${publicQrCodeUrl(qrCode.id)}?image=1` },
  })
}

export async function handleCreateCrmItemAction(
  config: CreateCrmItemActionConfig,
  { ctx, rule, deal }: AutomationContext
) {
  const sourceDeal = await findDealForCopy(ctx.workspaceId, deal.id)
  if (!sourceDeal) return
  const fields = renderParsedFieldMap(parseKeyValueText(config.fieldsText), deal)
  const title = renderAutomationTemplate(config.titleTemplate, deal)
  const ownerId = await resolveNewItemOwnerId(ctx.workspaceId, config.ownerId, sourceDeal.ownerId)
  if (config.entityType === "deal") {
    const target = await resolveNewDealTarget({
      workspaceId: ctx.workspaceId,
      sourceDeal,
      targetPipelineId: config.targetPipelineId,
      targetStageId: config.targetStageId,
    })
    const closesByField = !target.closedAt && (fields.status === DealStatus.WON || fields.status === DealStatus.LOST)
    const created = await prisma.deal.create({
      data: {
        ...target,
        ...(closesByField ? { status: String(fields.status), closedAt: new Date() } : {}),
        workspaceId: ctx.workspaceId,
        branchId: sourceDeal.branchId,
        ownerId,
        contactId: sourceDeal.contactId,
        title,
        priority: scalarString(fields.priority) ?? "medium",
        valueCents: scalarNumber(fields.valueCents) ?? 0,
        currency: scalarString(fields.currency) ?? (await getWorkspaceDefaultCurrency(ctx.workspaceId)),
      },
    })
    await invalidateDealCaches(ctx.workspaceId, [created.id], [created.pipelineId])
    await emitEvent({
      name: "deal.created",
      workspaceId: ctx.workspaceId,
      entityType: "deal",
      entityId: created.id,
      payload: { dealId: created.id, stageId: created.stageId, via: "automation", ruleId: rule.id },
    })
    await recordAutomationRuntimeTimeline({
      workspaceId: ctx.workspaceId,
      deal,
      type: "automation.crm_item_created",
      payload: { entityType: "deal", entityId: created.id, title },
    })
    return
  }

  const created = await prisma.lead.create({
    data: {
      workspaceId: ctx.workspaceId,
      orgUnitId: sourceDeal.orgUnitId,
      ownerId,
      contactId: sourceDeal.contactId,
      title,
      status: scalarString(fields.status) ?? "NEW",
      phone: scalarString(fields.phone),
      email: scalarString(fields.email),
      firstName: scalarString(fields.firstName),
      lastName: scalarString(fields.lastName),
      name: scalarString(fields.name),
    },
    select: { id: true, status: true, ownerId: true, contactId: true },
  })
  await recordAutomationRuntimeTimeline({
    workspaceId: ctx.workspaceId,
    deal,
    type: "automation.crm_item_created",
    payload: { entityType: "lead", entityId: created.id, title },
  })
  await announceCreatedLead({ workspaceId: ctx.workspaceId, ruleId: rule.id, lead: created })
}

/** ID kiritilmasa: bitimning o'zi, kontakti yoki u yaratilgan lid. */
async function resolveCrmItemId(
  config: GetCrmItemInformationActionConfig | DeleteGenericCrmItemActionConfig,
  deal: DealContext
): Promise<string | null> {
  if (config.entityId) return config.entityId
  if (config.entityType === "deal") return deal.id
  if (config.entityType === "contact") return deal.contactId
  const row = await prisma.deal.findFirst({
    where: { id: deal.id, workspaceId: deal.workspaceId },
    select: { leadId: true },
  })
  return row?.leadId ?? null
}

async function recordCrmItemMissing(deal: DealContext, entityType: string, entityId: string | null) {
  await recordAutomationRuntimeTimeline({
    workspaceId: deal.workspaceId,
    deal,
    type: "automation.crm_item_missing",
    payload: { entityType, entityId },
  })
}

export async function handleGetCrmItemInformationAction(
  config: GetCrmItemInformationActionConfig,
  { ctx, deal }: AutomationContext
) {
  const entityId = await resolveCrmItemId(config, deal)
  const values = entityId ? await loadCrmItemInfo(ctx.workspaceId, config.entityType, entityId) : null
  if (!values) return recordCrmItemMissing(deal, config.entityType, entityId)
  const selected = selectRuntimeFields(values, config.fields)
  await upsertAutomationDetails({
    workspaceId: ctx.workspaceId,
    entityType: "automation_runtime",
    entityId: deal.id,
    detailsType: "crm_item_information",
    values: selected,
    updatedByUserId: deal.ownerId,
  })
  if (config.writeToTimeline) {
    await recordAutomationRuntimeTimeline({
      workspaceId: ctx.workspaceId,
      deal,
      type: "automation.crm_item_information_collected",
      payload: { entityType: config.entityType, entityId, fields: selected },
    })
  }
}

async function loadCrmItemInfo(workspaceId: string, entityType: string, entityId: string): Promise<JsonObject | null> {
  if (entityType === "lead") {
    const lead = await prisma.lead.findFirst({ where: { id: entityId, workspaceId }, select: { id: true, title: true, status: true, ownerId: true, contactId: true, phone: true, email: true } })
    return lead ? { ...lead } : null
  }
  if (entityType === "contact") {
    const contact = await prisma.contact.findFirst({ where: { id: entityId, workspaceId }, select: { id: true, name: true, phone: true, email: true, ownerId: true } })
    return contact ? { ...contact } : null
  }
  const item = await prisma.deal.findFirst({ where: { id: entityId, workspaceId }, select: { id: true, title: true, status: true, ownerId: true, contactId: true, pipelineId: true, stageId: true, valueCents: true, currency: true } })
  return item ? { ...item } : null
}

export async function handleDeleteGenericCrmItemAction(
  config: DeleteGenericCrmItemActionConfig,
  { ctx, deal }: AutomationContext
) {
  const entityId = await resolveCrmItemId(config, deal)
  if (!entityId) return recordCrmItemMissing(deal, config.entityType, entityId)
  const live = { id: entityId, workspaceId: ctx.workspaceId, deletedAt: null }
  const data = { deletedAt: new Date() }
  const count =
    config.entityType === "lead"
      ? (await prisma.lead.updateMany({ where: live, data })).count
      : config.entityType === "contact"
        ? (await prisma.contact.updateMany({ where: live, data })).count
        : await softDeleteDealCascade(ctx.workspaceId, entityId, data.deletedAt)
  if (count === 0) return recordCrmItemMissing(deal, config.entityType, entityId)
  if (config.entityType === "deal") await invalidateDealCaches(ctx.workspaceId, [entityId])
  else await bumpDashboardCacheVersion(ctx.workspaceId)
  if (config.entityType === "lead") {
    // Ochiq doskalar kartani qayta so'raydi, topmaydi va olib tashlaydi
    await broadcastRealtime(ctx.workspaceId, {
      type: "lead.updated",
      payload: { leadId: entityId, sourceTs: Date.now() },
    })
  }
  await recordAutomationRuntimeTimeline({
    workspaceId: ctx.workspaceId,
    deal,
    type: "automation.crm_item_deleted",
    payload: { entityType: config.entityType, entityId, mode: config.mode },
  })
}

export async function handleGetEmployeeInformationAction(
  config: GetEmployeeInformationActionConfig,
  { ctx, deal }: AutomationContext
) {
  const userId = config.userId ?? deal.ownerId
  if (!userId) return
  const member = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId: ctx.workspaceId, userId } },
    select: { user: { select: { id: true, name: true, email: true, phone: true, avatarUrl: true } }, customRole: { select: { name: true } }, orgUnitId: true },
  })
  if (!member) return
  const selected = selectRuntimeFields({ ...member.user, roleName: member.customRole?.name ?? null, orgUnitId: member.orgUnitId }, config.fields)
  await upsertAutomationDetails({
    workspaceId: ctx.workspaceId,
    entityType: "automation_runtime",
    entityId: deal.id,
    detailsType: "employee_information",
    values: selected,
    updatedByUserId: deal.ownerId,
  })
  if (config.writeToTimeline) {
    await recordAutomationRuntimeTimeline({ workspaceId: ctx.workspaceId, deal, type: "automation.employee_information_collected", payload: { userId, fields: selected } })
  }
}

export async function handleGenerateCodeAction(
  config: GenerateCodeActionConfig,
  { ctx, deal }: AutomationContext
) {
  const code = generateCode(config)
  await mergeAutomationDetails({
    workspaceId: ctx.workspaceId,
    entityType: VARIABLE_ENTITY_TYPE,
    entityId: deal.id,
    detailsType: "default",
    values: { [config.resultKey]: code },
    updatedByUserId: deal.ownerId,
  })
  await recordAutomationRuntimeTimeline({ workspaceId: ctx.workspaceId, deal, type: "automation.code_generated", payload: { resultKey: config.resultKey, code } })
}
