import { prisma } from "../db"
import { emitEvent, recordTimelineEvent } from "../events"
import { logger } from "../logger"
import { invalidateDealCaches } from "@/lib/server/services/deal/deal.service"
import { DEAL_STATUS_LABELS } from "@/lib/constants"
import { parseMoneyInputToCents } from "@/lib/currency"
import { resolveClosedAtTransition } from "@/lib/server/services/deal/deal-transition"
import {
  ensureWorkspaceUserIds,
  parseKeyValueText,
  renderParsedFieldMap,
  TIMELINE_ENTITY_DEAL,
} from "./crm-action-utils"
import type {
  ChangeObserversActionConfig,
  ChangeResponsiblePersonActionConfig,
  UpdateCrmItemActionConfig,
} from "./schemas"
import type { AutomationContext } from "./types"

type DealAutomationUpdateData = {
  title?: string
  status?: string
  priority?: string
  leadSource?: string | null
  leadSourceId?: string | null
  serviceTypeId?: string | null
  universityId?: string | null
  facultyId?: string | null
  programId?: string | null
  currency?: string
  valueCents?: number
}

type TrackedDealField = keyof DealAutomationUpdateData

function stringOrNull(value: string | number | boolean | null): string | null {
  if (value === null) return null
  const text = String(value).trim()
  return text.length > 0 ? text : null
}

function numberOrZero(value: string | number | boolean | null): number {
  const parsed = typeof value === "number" ? value : Number.parseInt(String(value ?? "0"), 10)
  return Number.isFinite(parsed) ? Math.trunc(parsed) : 0
}

function buildDealUpdateData(fieldsText: string, deal: AutomationContext["deal"]): DealAutomationUpdateData {
  const fields = renderParsedFieldMap(parseKeyValueText(fieldsText), deal)
  const data: DealAutomationUpdateData = {}

  for (const [field, value] of Object.entries(fields)) {
    switch (field) {
      case "title":
        data.title = String(value ?? "")
        break
      case "status":
        // Noma'lum holat bitimni ro'yxat va hisobotlardan yo'qotib qo'yadi
        if (Object.hasOwn(DEAL_STATUS_LABELS, String(value))) data.status = String(value)
        break
      case "priority":
        data.priority = String(value ?? "")
        break
      case "leadSource":
        data.leadSource = stringOrNull(value)
        break
      case "leadSourceId":
        data.leadSourceId = stringOrNull(value)
        break
      case "serviceTypeId":
        data.serviceTypeId = stringOrNull(value)
        break
      case "universityId":
        data.universityId = stringOrNull(value)
        break
      case "facultyId":
        data.facultyId = stringOrNull(value)
        break
      case "programId":
        data.programId = stringOrNull(value)
        break
      case "currency":
        data.currency = String(value ?? "USD").toUpperCase()
        break
      case "value": {
        // Butun birlikdagi summa; o'qib bo'lmasa bitim summasi 0 ga tushmasin
        const cents = value === null || value === "" ? null : parseMoneyInputToCents(String(value))
        if (cents !== null) data.valueCents = cents
        break
      }
      case "valueCents":
        data.valueCents = numberOrZero(value)
        break
      default:
        break
    }
  }

  return data
}

async function emitDealFieldChanges(input: {
  workspaceId: string
  dealId: string
  before: Record<TrackedDealField, string | number | null>
  after: Record<TrackedDealField, string | number | null>
  fields: TrackedDealField[]
}) {
  for (const field of input.fields) {
    const previousValue = input.before[field]
    const nextValue = input.after[field]
    if (previousValue === nextValue) continue
    await emitEvent({
      name: "deal.field_changed",
      workspaceId: input.workspaceId,
      entityType: TIMELINE_ENTITY_DEAL,
      entityId: input.dealId,
      payload: {
        dealId: input.dealId,
        field,
        from: previousValue,
        to: nextValue,
        via: "automation",
      },
    })
  }
}

type ForeignKeyField = "leadSourceId" | "serviceTypeId" | "universityId" | "facultyId" | "programId"

async function foreignKeyExists(workspaceId: string, field: ForeignKeyField, id: string): Promise<boolean> {
  const where = { id, workspaceId }
  switch (field) {
    case "leadSourceId":
      return Boolean(await prisma.leadSource.findFirst({ where: { ...where, deletedAt: null }, select: { id: true } }))
    case "serviceTypeId":
      return Boolean(await prisma.serviceType.findFirst({ where, select: { id: true } }))
    case "universityId":
      return Boolean(await prisma.university.findFirst({ where, select: { id: true } }))
    case "facultyId":
      return Boolean(await prisma.faculty.findFirst({ where, select: { id: true } }))
    case "programId":
      return Boolean(await prisma.program.findFirst({ where, select: { id: true } }))
  }
}

/** Boshqa workspace'ga tegishli yoki mavjud bo'lmagan bog'lanish ID'larini olib tashlaydi (S25). */
export async function dropInvalidForeignKeys(
  workspaceId: string,
  data: Partial<Record<ForeignKeyField, string | null>>
): Promise<void> {
  const fkFields: ForeignKeyField[] = ["leadSourceId", "serviceTypeId", "universityId", "facultyId", "programId"]
  for (const field of fkFields) {
    const value = data[field]
    if (typeof value !== "string" || value.length === 0) continue
    if (!(await foreignKeyExists(workspaceId, field, value))) {
      logger.warn({ workspaceId, field, value }, "[automation] invalid reference ignored")
      delete data[field]
    }
  }
}

export async function handleUpdateCrmItemAction(config: UpdateCrmItemActionConfig, { ctx, deal }: AutomationContext) {
  const data = buildDealUpdateData(config.fieldsText, deal)
  await dropInvalidForeignKeys(ctx.workspaceId, data)
  const fields = Object.keys(data) as TrackedDealField[]
  if (fields.length === 0) return

  const before = await prisma.deal.findFirst({
    where: { id: deal.id, workspaceId: ctx.workspaceId },
    select: {
      title: true,
      status: true,
      priority: true,
      leadSource: true,
      leadSourceId: true,
      serviceTypeId: true,
      universityId: true,
      facultyId: true,
      programId: true,
      currency: true,
      valueCents: true,
    },
  })
  if (!before) return

  const updated = await prisma.deal.update({
    where: { id: deal.id, workspaceId: ctx.workspaceId },
    data: {
      ...data,
      ...(data.status === undefined ? {} : resolveClosedAtTransition(before.status, data.status, new Date())),
      version: { increment: 1 },
    },
    select: {
      title: true,
      status: true,
      priority: true,
      leadSource: true,
      leadSourceId: true,
      serviceTypeId: true,
      universityId: true,
      facultyId: true,
      programId: true,
      currency: true,
      valueCents: true,
    },
  })

  await invalidateDealCaches(ctx.workspaceId, [deal.id], [deal.pipelineId])

  await emitDealFieldChanges({
    workspaceId: ctx.workspaceId,
    dealId: deal.id,
    before,
    after: updated,
    fields,
  })

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_DEAL,
    entityId: deal.id,
    type: "automation.crm_item_updated",
    payload: { fields, via: "automation" },
  })
}

export async function handleChangeObserversAction(config: ChangeObserversActionConfig, { ctx, deal }: AutomationContext) {
  const userIds = await ensureWorkspaceUserIds(ctx.workspaceId, config.observerUserIds)
  const users = userIds.map((id) => ({ id }))

  if (config.mode === "add") {
    await prisma.deal.update({
      where: { id: deal.id, workspaceId: ctx.workspaceId },
      data: { observers: { connect: users } },
    })
  } else if (config.mode === "remove") {
    await prisma.deal.update({
      where: { id: deal.id, workspaceId: ctx.workspaceId },
      data: { observers: { disconnect: users } },
    })
  } else {
    await prisma.deal.update({
      where: { id: deal.id, workspaceId: ctx.workspaceId },
      data: { observers: { set: users } },
    })
  }

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_DEAL,
    entityId: deal.id,
    type: "automation.observers_changed",
    payload: { mode: config.mode, observerUserIds: userIds, via: "automation" },
  })
}

export async function handleChangeResponsiblePersonAction(
  config: ChangeResponsiblePersonActionConfig,
  { ctx, deal }: AutomationContext
) {
  const userIds = await ensureWorkspaceUserIds(ctx.workspaceId, [config.userId])
  const userId = userIds[0]
  if (!userId) return
  if (deal.ownerId === userId) return

  await prisma.deal.update({
    where: { id: deal.id, workspaceId: ctx.workspaceId },
    data: { ownerId: userId },
  })

  await emitEvent({
    name: "deal.owner_changed",
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_DEAL,
    entityId: deal.id,
    payload: { dealId: deal.id, fromUserId: deal.ownerId, toUserId: userId, via: "automation" },
  })

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_DEAL,
    entityId: deal.id,
    type: "automation.responsible_changed",
    payload: { fromUserId: deal.ownerId, toUserId: userId, via: "automation" },
  })
}
