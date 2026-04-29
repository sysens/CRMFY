import { randomBytes, randomUUID } from "crypto"
import { prisma } from "../db"
import { emitEvent } from "../events"
import type {
  CreateCrmItemActionConfig,
  CreateQrCodeActionConfig,
  DeleteGenericCrmItemActionConfig,
  GenerateCodeActionConfig,
  GetCrmItemInformationActionConfig,
  GetEmployeeInformationActionConfig,
} from "./schemas"
import type { AutomationContext } from "./types"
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
import { renderAutomationTemplate } from "./templates"
import type { JsonObject } from "@/lib/shared/json"

const QR_ENTITY_TYPE = "automation_qr_code"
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
  await upsertAutomationDetails({
    workspaceId: ctx.workspaceId,
    entityType: QR_ENTITY_TYPE,
    entityId: qrCodeId,
    detailsType: "default",
    values: {
      qrCodeId,
      label,
      purpose: config.purpose,
      dealId: deal.id,
      publicPath: `/qr/${qrCodeId}`,
      usedAt: null,
    },
    updatedByUserId: deal.ownerId,
  })

  await recordAutomationRuntimeTimeline({
    workspaceId: ctx.workspaceId,
    deal,
    type: "automation.qr_code_created",
    payload: { qrCodeId, label, purpose: config.purpose, publicPath: `/qr/${qrCodeId}` },
  })
}

export async function handleCreateCrmItemAction(
  config: CreateCrmItemActionConfig,
  { ctx, deal }: AutomationContext
) {
  const fields = renderParsedFieldMap(parseKeyValueText(config.fieldsText), deal)
  const title = renderAutomationTemplate(config.titleTemplate, deal)
  if (config.entityType === "deal") {
    const created = await prisma.deal.create({
      data: {
        workspaceId: ctx.workspaceId,
        pipelineId: config.targetPipelineId ?? deal.pipelineId,
        stageId: config.targetStageId ?? deal.stageId,
        ownerId: config.ownerId ?? deal.ownerId ?? undefined,
        contactId: deal.contactId ?? undefined,
        title,
        status: scalarString(fields.status) ?? "open",
        priority: scalarString(fields.priority) ?? "medium",
        valueCents: scalarNumber(fields.valueCents) ?? 0,
        currency: scalarString(fields.currency) ?? "USD",
      },
    })
    await emitEvent({
      name: "deal.created",
      workspaceId: ctx.workspaceId,
      entityType: "deal",
      entityId: created.id,
      payload: { dealId: created.id, stageId: created.stageId, via: "automation" },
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
      ownerId: config.ownerId ?? deal.ownerId ?? undefined,
      contactId: deal.contactId ?? undefined,
      title,
      status: scalarString(fields.status) ?? "NEW",
      phone: scalarString(fields.phone),
      email: scalarString(fields.email),
      firstName: scalarString(fields.firstName),
      lastName: scalarString(fields.lastName),
      name: scalarString(fields.name),
    },
  })
  await recordAutomationRuntimeTimeline({
    workspaceId: ctx.workspaceId,
    deal,
    type: "automation.crm_item_created",
    payload: { entityType: "lead", entityId: created.id, title },
  })
}

export async function handleGetCrmItemInformationAction(
  config: GetCrmItemInformationActionConfig,
  { ctx, deal }: AutomationContext
) {
  const entityId = config.entityId ?? (config.entityType === "deal" ? deal.id : deal.contactId ?? "")
  if (!entityId) return
  const values = await loadCrmItemInfo(ctx.workspaceId, config.entityType, entityId)
  if (!values) return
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
  const entityId = config.entityId ?? (config.entityType === "deal" ? deal.id : deal.contactId ?? "")
  if (!entityId) return
  const deletedAt = new Date()
  if (config.entityType === "lead") {
    await prisma.lead.updateMany({ where: { id: entityId, workspaceId: ctx.workspaceId }, data: { deletedAt } })
  } else if (config.entityType === "contact") {
    await prisma.contact.updateMany({ where: { id: entityId, workspaceId: ctx.workspaceId }, data: { deletedAt } })
  } else {
    await prisma.deal.updateMany({ where: { id: entityId, workspaceId: ctx.workspaceId }, data: { deletedAt } })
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
