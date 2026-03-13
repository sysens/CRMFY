import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { canAccessEntity, hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { validateCsrfToken } from "@/lib/server/csrf"
import {
  assertRequiredCustomFields,
  getCustomFieldValidationMessage,
  upsertCustomFieldValues,
} from "@/lib/server/custom-fields"
import { prisma } from "@/lib/server/db"
import {
  getEntityPreferenceErrorMessage,
  resolveEducationPreference,
  resolveServiceTypeContext,
} from "@/lib/server/entity-preferences"
import { recordTimelineEvent } from "@/lib/server/events"
import { getLeadSourceByIdOrSlug, slugifyLeadSource } from "@/lib/server/lead-sources"
import { serializeDeal } from "@/lib/server/services/deal/deal.serializer"
import { DealStatus, getStatusFromStageType, isClosingStatus } from "@/lib/server/services/deal/deal.enums"
import { isSupportedCurrencyInput, normalizeCurrencyForStorage } from "@/lib/currency"
import { CustomFieldEntityType, TimelineEntityType } from "@/lib/shared/prisma-enums"

const jsonValueSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.date(),
  z.array(z.string()),
  z.array(z.number()),
  z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
  z.null(),
])

const customFieldValueSchema = z.object({
  fieldId: z.string().min(1),
  value: jsonValueSchema,
})

const updateSchema = z.object({
  title: z.string().min(1).optional(),
  pipelineId: z.string().optional(),
  stageId: z.string().optional(),
  contactId: z.string().nullable().optional(),
  ownerId: z.string().nullable().optional(),
  serviceTypeId: z.string().trim().min(1).nullable().optional(),
  universityId: z.string().trim().min(1).nullable().optional(),
  facultyId: z.string().trim().min(1).nullable().optional(),
  programId: z.string().trim().min(1).nullable().optional(),
  valueCents: z.number().int().optional(),
  boardOrder: z.number().int().min(0).optional(),
  currency: z.string().trim().min(1).max(10).optional(),
  status: z.string().trim().min(1).optional(),
  leadSource: z.string().trim().nullable().optional(),
  leadSourceId: z.string().trim().nullable().optional(),
  customFields: z.array(customFieldValueSchema).optional(),
})

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "deals", "view"))) {
    return NextResponse.json({ error: "Missing permission: deals:view" }, { status: 403 })
  }

  const { id } = await params
  const deal = await serializeDeal(auth.workspace.id, id)
  if (!deal) return NextResponse.json({ error: "Not found" }, { status: 404 })

  if (!(await canAccessEntity(auth, deal, "deals:view_all"))) {
    return NextResponse.json({ error: "Forbidden: No access to this deal" }, { status: 403 })
  }

  return NextResponse.json({ deal })
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "deals", "edit"))) {
    return NextResponse.json({ error: "Missing permission: deals:edit" }, { status: 403 })
  }

  const parsed = updateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const body = parsed.data
  if (body.currency && !isSupportedCurrencyInput(body.currency)) {
    return NextResponse.json(
      { error: "Unsupported currency. Allowed: USD, UZS, RUB, EUR, TR" },
      { status: 400 }
    )
  }

  const workspaceId = auth.workspace.id
  const deal = await prisma.deal.findFirst({ where: { id: id, workspaceId, deletedAt: null } })
  if (!deal) return NextResponse.json({ error: "Not found" }, { status: 404 })

  if (!(await canAccessEntity(auth, deal, "deals:edit_all"))) {
    return NextResponse.json({ error: "Forbidden: No edit access" }, { status: 403 })
  }
  const canEditAllDeals = await hasPermissionForAuth(auth, "deals:edit_all")

  // Handle versioning/optimistic locking
  const currentVersion = parseInt(req.headers.get("x-deal-version") || "0")
  if (currentVersion && currentVersion !== deal.version) {
    return NextResponse.json({ 
      error: "Conflict: Deal was modified by another user", 
      currentDeal: deal 
    }, { status: 409 })
  }

  const data: Record<string, unknown> = {
    version: { increment: 1 }
  }
  const hasEducationInput =
    body.universityId !== undefined || body.facultyId !== undefined || body.programId !== undefined
  
  // Helper for stage changes
  const handleStageChange = async () => {
    if (body.stageId) {
      const stage = await prisma.stage.findFirst({ where: { id: body.stageId, workspaceId } })
      if (!stage) throw new Error("Stage not found")
      if (body.pipelineId && body.pipelineId !== stage.pipelineId) throw new Error("Stage does not belong to pipeline")
      return { targetStageId: stage.id, targetPipelineId: stage.pipelineId, targetStatus: getStatusFromStageType(stage.stageType) }
    } else if (body.pipelineId && body.pipelineId !== deal.pipelineId) {
      throw new Error("Provide a stage in the target pipeline")
    }
    return { targetStageId: deal.stageId, targetPipelineId: deal.pipelineId, targetStatus: deal.status }
  }

  // Helper for lead source
  const handleLeadSource = async () => {
    if (body.leadSourceId) {
      const source = await getLeadSourceByIdOrSlug(workspaceId, body.leadSourceId)
      if (!source) throw new Error("Lead source not found")
      return { leadSource: source.slug }
    } else if (body.leadSource !== undefined) {
      return { leadSource: body.leadSource === null ? null : slugifyLeadSource(body.leadSource) }
    }
    return {}
  }

  // Helper for contact
  const handleContact = async () => {
    if (body.contactId === undefined) return {}
    if (body.contactId === null) return { contact: { disconnect: true } }
    const contact = await prisma.contact.findFirst({ where: { id: body.contactId, workspaceId } })
    if (!contact) throw new Error("Contact not found")
    return { contact: { connect: { id: contact.id } } }
  }

  // Helper for owner
  const handleOwner = async () => {
    if (body.ownerId === undefined) return {}
    if (!canEditAllDeals && body.ownerId !== auth.user.id) {
      throw new Error("Siz faqat o'zingizga biriktirilgan bitimni tanlashingiz mumkin")
    }
    if (body.ownerId === null) return { owner: { disconnect: true } }
    const member = await prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId: body.ownerId } },
    })
    if (!member) throw new Error("Owner not in workspace")
    return { owner: { connect: { id: body.ownerId } } }
  }

  try {
    const serviceType = await resolveServiceTypeContext({
      workspaceId,
      serviceTypeId: body.serviceTypeId,
      fallbackServiceTypeId: body.serviceTypeId === undefined ? deal.serviceTypeId : null,
    })
    const educationPreference = hasEducationInput
      ? await resolveEducationPreference({
          workspaceId,
          universityId: body.universityId,
          facultyId: body.facultyId,
          programId: body.programId,
        })
      : {
          universityId: deal.universityId ?? null,
          facultyId: deal.facultyId ?? null,
          programId: deal.programId ?? null,
        }

    const { targetStageId, targetPipelineId, targetStatus } = await handleStageChange()
    const leadSourceUpdate = await handleLeadSource()
    const contactUpdate = await handleContact()
    const ownerUpdate = await handleOwner()
    const autoOwnerUpdate =
      deal.ownerId == null
        ? { owner: { connect: { id: auth.user.id } } }
        : {}

    await assertRequiredCustomFields({
      workspaceId,
      entityType: CustomFieldEntityType.deal,
      entityId: deal.id,
      values: body.customFields ?? [],
      serviceTypeKey: serviceType.key,
    })

    let stageChanged = false
    let statusChanged = false
    
    // Apply updates
    if (body.status !== undefined && body.status !== targetStatus) {
        data.status = body.status
        statusChanged = true
    } else if (targetStatus !== deal.status) {
        data.status = targetStatus
        statusChanged = true
    }

    if (statusChanged) {
        data.closedAt = isClosingStatus(data.status as string) ? new Date() : (data.status === DealStatus.OPEN ? null : undefined)
    }

    if (targetStageId !== deal.stageId || targetPipelineId !== deal.pipelineId) {
      const nextBoardOrder =
        body.boardOrder !== undefined
          ? body.boardOrder
          : ((await prisma.deal.aggregate({
              where: {
                workspaceId,
                stageId: targetStageId,
                deletedAt: null,
              },
              _max: { boardOrder: true },
            }))._max.boardOrder ?? -1) + 1
      data.stage = { connect: { id: targetStageId } }
      data.pipeline = { connect: { id: targetPipelineId } }
      data.stageChangedAt = new Date()
      data.boardOrder = nextBoardOrder
      stageChanged = true
    }

    if (body.boardOrder !== undefined && !stageChanged) {
      data.boardOrder = body.boardOrder
    }

    Object.assign(data, leadSourceUpdate, contactUpdate, autoOwnerUpdate, ownerUpdate)
    if (body.serviceTypeId !== undefined) {
      data.serviceType = { connect: { id: serviceType.id } }
    }
    if (hasEducationInput) {
      data.university = educationPreference.universityId
        ? { connect: { id: educationPreference.universityId } }
        : { disconnect: true }
      data.faculty = educationPreference.facultyId
        ? { connect: { id: educationPreference.facultyId } }
        : { disconnect: true }
      data.program = educationPreference.programId
        ? { connect: { id: educationPreference.programId } }
        : { disconnect: true }
    }
    if (body.title) data.title = body.title
    if (body.valueCents !== undefined) data.valueCents = body.valueCents
    if (body.currency) data.currency = normalizeCurrencyForStorage(body.currency)

    if (Object.keys(data).length > 1) { // > 1 because version is always there
      await prisma.deal.update({ where: { id: deal.id }, data })
      await createAuditLog({
        action: AuditAction.UPDATE,
        entityType: "deal",
        entityId: deal.id,
        payload: data,
        userId: auth.user.id,
        workspaceId,
      })
    }

    if (body.customFields?.length) {
      try {
        await upsertCustomFieldValues({
          workspaceId,
          entityType: CustomFieldEntityType.deal,
          entityId: deal.id,
          values: body.customFields,
          serviceTypeKey: serviceType.key,
        })
      } catch (err) {
        return NextResponse.json(
          { error: getCustomFieldValidationMessage(err) },
          { status: 400 }
        )
      }
    }

    if (stageChanged) {
      await recordTimelineEvent({
        workspaceId,
        entityType: TimelineEntityType.deal,
        entityId: deal.id,
        type: "deal.stage_changed",
        payload: {
          fromStageId: deal.stageId,
          toStageId: targetStageId,
          fromPipelineId: deal.pipelineId,
          toPipelineId: targetPipelineId,
        },
      })
    }

    const result = await serializeDeal(workspaceId, deal.id)
    return NextResponse.json({ deal: result })

  } catch (error) {
      return NextResponse.json({
        error:
          error instanceof Error && getEntityPreferenceErrorMessage(error) !== "Invalid entity preference input"
            ? getEntityPreferenceErrorMessage(error)
            : 
          error instanceof Error && error.name === "CustomFieldValidationError"
            ? getCustomFieldValidationMessage(error)
            : error instanceof Error
              ? error.message
              : "An error occurred",
      }, { status: 400 })
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "deals", "delete"))) {
    return NextResponse.json({ error: "Missing permission: deals:delete" }, { status: 403 })
  }

  const workspaceId = auth.workspace.id
  const deal = await prisma.deal.findFirst({
    where: { id: id, workspaceId, deletedAt: null },
  })
  if (!deal) return NextResponse.json({ error: "Not found" }, { status: 404 })
  
  if (!(await canAccessEntity(auth, deal, "deals:delete_all"))) {
    return NextResponse.json({ error: "Forbidden: No delete access" }, { status: 403 })
  }

  const now = new Date()
  await prisma.$transaction([
    prisma.deal.update({
      where: { id: id },
      data: { deletedAt: now },
    }),
    prisma.task.updateMany({
      where: { dealId: id, deletedAt: null },
      data: { deletedAt: now },
    }),
    prisma.note.updateMany({
      where: { dealId: id, deletedAt: null },
      data: { deletedAt: now },
    })
  ])

  await createAuditLog({
    action: AuditAction.DELETE,
    entityType: "deal",
    entityId: id,
    userId: auth.user.id,
    workspaceId,
    payload: { title: deal.title }
  })

  await prisma.timelineEvent.create({
    data: {
      workspaceId,
      entityType: TimelineEntityType.deal,
      entityId: id,
      type: "deleted",
      payloadJson: { title: deal.title, deletedAt: now }
    }
  })

  return NextResponse.json({ success: true })
}
