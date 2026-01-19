import { CustomFieldEntityType, Prisma, TimelineEntityType } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { checkPermission, canAccessEntity, isAgent } from "@/lib/server/permissions"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { upsertCustomFieldValues } from "@/lib/server/custom-fields"
import { prisma } from "@/lib/server/db"
import { recordTimelineEvent } from "@/lib/server/events"
import { getLeadSourceByIdOrSlug, slugifyLeadSource } from "@/lib/server/lead-sources"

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
  valueCents: z.number().int().optional(),
  currency: z.string().trim().min(1).max(10).optional(),
  status: z.string().trim().min(1).optional(),
  leadSource: z.string().trim().nullable().optional(),
  leadSourceId: z.string().trim().nullable().optional(),
  customFields: z.array(customFieldValueSchema).optional(),
})

async function serializeDeal(workspaceId: string, dealId: string) {
  const deal = await prisma.deal.findFirst({
    where: { id: dealId, workspaceId, deletedAt: null },
    include: { pipeline: true, stage: true, contact: true, owner: true },
  })
  if (!deal) return null

  const customFields = await prisma.customFieldValue.findMany({
    where: {
      workspaceId,
      entityType: CustomFieldEntityType.deal,
      entityId: dealId,
    },
    include: { field: true },
  })

  return { ...deal, customFields }
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })

  const { id } = await params
  const deal = await serializeDeal(auth.workspace.id, id)
  if (!deal) return NextResponse.json({ error: "Not found" }, { status: 404 })

  if (!canAccessEntity(auth, deal, "deals:view_all")) {
    return NextResponse.json({ error: "Forbidden: No access to this deal" }, { status: 403 })
  }

  return NextResponse.json({ deal })
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })

  const parsed = updateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const body = parsed.data
  const workspaceId = auth.workspace.id
  const deal = await prisma.deal.findFirst({ where: { id: id, workspaceId, deletedAt: null } })
  if (!deal) return NextResponse.json({ error: "Not found" }, { status: 404 })

  if (!canAccessEntity(auth, deal, "deals:edit_all")) {
    return NextResponse.json({ error: "Forbidden: No edit access" }, { status: 403 })
  }

  // Handle versioning/optimistic locking
  const currentVersion = parseInt(req.headers.get("x-deal-version") || "0")
  if (currentVersion && currentVersion !== deal.version) {
    return NextResponse.json({ 
      error: "Conflict: Deal was modified by another user", 
      currentDeal: deal 
    }, { status: 409 })
  }

  const data: Prisma.DealUpdateInput = {
    version: { increment: 1 }
  }
  let stageChanged = false
  let statusChanged = false
  let targetStageId = deal.stageId
  let targetPipelineId = deal.pipelineId
  let targetStatus = deal.status

  if (body.stageId) {
    const stage = await prisma.stage.findFirst({ where: { id: body.stageId, workspaceId } })
    if (!stage) return NextResponse.json({ error: "Stage not found" }, { status: 404 })
    if (body.pipelineId && body.pipelineId !== stage.pipelineId) {
      return NextResponse.json({ error: "Stage does not belong to pipeline" }, { status: 400 })
    }
    targetStageId = stage.id
    targetPipelineId = stage.pipelineId
    
    // Auto-update status based on stage type if stage changed
    if (targetStageId !== deal.stageId) {
      targetStatus = stage.stageType === "won" ? "won" : stage.stageType === "lost" ? "lost" : "open"
    }
  } else if (body.pipelineId && body.pipelineId !== deal.pipelineId) {
    return NextResponse.json({ error: "Provide a stage in the target pipeline" }, { status: 400 })
  }

  if (body.status !== undefined && body.status !== targetStatus) {
    targetStatus = body.status
    statusChanged = true
  }

  if (targetStageId !== deal.stageId || targetPipelineId !== deal.pipelineId) {
    data.stage = { connect: { id: targetStageId } }
    data.pipeline = { connect: { id: targetPipelineId } }
    data.stageChangedAt = new Date()
    stageChanged = true
  }

  if (targetStatus !== deal.status) {
    data.status = targetStatus
    statusChanged = true
    
    const isClosing = targetStatus === "won" || targetStatus === "lost"
    data.closedAt = isClosing ? new Date() : (targetStatus === "open" ? null : undefined)
  }
  if (body.leadSource !== undefined || body.leadSourceId !== undefined) {
    if (body.leadSourceId) {
      const source = await getLeadSourceByIdOrSlug(workspaceId, body.leadSourceId)
      if (!source) return NextResponse.json({ error: "Lead source not found" }, { status: 404 })
      data.leadSource = source.slug
    } else if (body.leadSource !== undefined) {
      data.leadSource = body.leadSource === null ? null : slugifyLeadSource(body.leadSource)
    }
  }

  if (body.contactId !== undefined) {
    if (body.contactId === null) {
      data.contact = { disconnect: true }
    } else {
      const contact = await prisma.contact.findFirst({ where: { id: body.contactId, workspaceId } })
      if (!contact) return NextResponse.json({ error: "Contact not found" }, { status: 404 })
      data.contact = { connect: { id: contact.id } }
    }
  }

  if (body.ownerId !== undefined) {
    if (isAgent(auth) && body.ownerId !== auth.user.id) {
      return NextResponse.json({ error: "Agents cannot reassign deals" }, { status: 403 })
    }
    if (body.ownerId === null) {
      data.owner = { disconnect: true }
    } else {
      const member = await prisma.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId, userId: body.ownerId } },
      })
      if (!member) return NextResponse.json({ error: "Owner not in workspace" }, { status: 400 })
      data.owner = { connect: { id: body.ownerId } }
    }
  }

    if (Object.keys(data).length) {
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
      })
    } catch (err) {
      return NextResponse.json({ error: "Invalid custom field values" }, { status: 400 })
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
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })

  const workspaceId = auth.workspace.id
  const deal = await prisma.deal.findFirst({
    where: { id: id, workspaceId, deletedAt: null },
  })
  if (!deal) return NextResponse.json({ error: "Not found" }, { status: 404 })
  
  if (!canAccessEntity(auth, deal, "deals:delete_all")) {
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
