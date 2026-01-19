import { CustomFieldEntityType, TimelineEntityType } from "@prisma/client"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { emitEvent, recordTimelineEvent } from "@/lib/server/events"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { redis } from "@/lib/server/redis"

const moveSchema = z.object({
  stageId: z.string().min(1),
})

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const parsed = moveSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const workspaceId = auth.workspace.id
  const deal = await prisma.deal.findUnique({ where: { id: id, workspaceId } })
  if (!deal) return NextResponse.json({ error: "Not found" }, { status: 404 })

  const stage = await prisma.stage.findFirst({ where: { id: parsed.data.stageId, workspaceId } })
  if (!stage) return NextResponse.json({ error: "Stage not found" }, { status: 404 })

  if (stage.id === deal.stageId) {
    return NextResponse.json({ deal })
  }

  const newStatus = stage.stageType === "won" ? "won" : stage.stageType === "lost" ? "lost" : "open"
  const isClosing = newStatus === "won" || newStatus === "lost"
  
  await prisma.deal.update({
    where: { id: deal.id },
    data: { 
      stageId: stage.id, 
      pipelineId: stage.pipelineId,
      stageChangedAt: new Date(),
      status: newStatus,
      closedAt: isClosing ? new Date() : (newStatus === "open" ? null : undefined),
    },
  })

  await createAuditLog({
    action: AuditAction.UPDATE,
    entityType: "deal",
    entityId: deal.id,
    userId: auth.user.id,
    workspaceId,
    payload: {
      action: "move_stage",
      fromStageId: deal.stageId,
      toStageId: stage.id,
      fromPipelineId: deal.pipelineId,
      toPipelineId: stage.pipelineId,
    }
  })

  await recordTimelineEvent({
    workspaceId,
    entityType: TimelineEntityType.deal,
    entityId: deal.id,
    type: "deal.stage_changed",
    payload: {
      fromStageId: deal.stageId,
      toStageId: stage.id,
      fromPipelineId: deal.pipelineId,
      toPipelineId: stage.pipelineId,
    },
  })

    await emitEvent({
        name: "deal.stage_changed",
        workspaceId,
        entityType: TimelineEntityType.deal,
        entityId: deal.id,
        payload: {
          fromStageId: deal.stageId,
          toStageId: stage.id,
          fromPipelineId: deal.pipelineId,
          toPipelineId: stage.pipelineId,
        },
      })

        // Invalidate dashboard cache
        const cacheKeys = await redis.keys(`dashboard:stats:${workspaceId}:*`)
        if (cacheKeys.length > 0) {
          await redis.del(...cacheKeys)
        }

        const serialized = await prisma.deal.findUnique({

    where: { id: deal.id, workspaceId },
    include: { pipeline: true, stage: true, contact: true, owner: true },
  })

  const customFields = await prisma.customFieldValue.findMany({
    where: {
      workspaceId,
      entityType: CustomFieldEntityType.deal,
      entityId: deal.id,
    },
    include: { field: true },
  })

  return NextResponse.json({ deal: serialized ? { ...serialized, customFields } : null })
}