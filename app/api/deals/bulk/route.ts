import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/server/db"
import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
const MAX_BULK_ITEMS = 100

type BulkDealRow = {
  id: string
  ownerId: string | null
}

const bulkSchema = z.object({
  ids: z.array(z.string()).min(1).max(MAX_BULK_ITEMS),
  action: z.enum(["delete", "move"]),
  stageId: z.string().optional(),
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const body = await req.json().catch(() => ({}))
  const parsed = bulkSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const uniqueIds = Array.from(new Set(parsed.data.ids.map((id) => id.trim()).filter((id) => id.length > 0)))
  if (uniqueIds.length === 0) {
    return NextResponse.json({ error: "ids is required" }, { status: 400 })
  }

  const { action, stageId } = parsed.data
  const workspaceId = auth.workspace.id
  const requiredAction = action === "delete" ? "delete" : "edit"
  const allowed = await hasResourceActionForAuth(auth, "deals", requiredAction)
  if (!allowed) {
    return NextResponse.json({ error: `Missing permission: deals:${requiredAction}` }, { status: 403 })
  }

  const deals = (await prisma.deal.findMany({
    where: {
      workspaceId,
      id: { in: uniqueIds },
      deletedAt: null,
    },
    select: { id: true, ownerId: true },
  })) as BulkDealRow[]

  if (deals.length !== uniqueIds.length) {
    return NextResponse.json({ error: "One or more deals not found" }, { status: 404 })
  }

  const hasAllPermission = await hasPermissionForAuth(
    auth,
    action === "delete" ? "deals:delete_all" : "deals:edit_all"
  )
  if (!hasAllPermission) {
    const hasForeignDeal = deals.some((deal: BulkDealRow) => deal.ownerId !== auth.user.id)
    if (hasForeignDeal) {
      return NextResponse.json({ error: "Forbidden: No access to one or more deals" }, { status: 403 })
    }
  }

  const scopedDealIds = deals.map((deal: BulkDealRow) => deal.id)

  if (action === "delete") {
    const now = new Date()
    // Soft delete deals and their related tasks/notes
    await prisma.$transaction([
      prisma.deal.updateMany({
        where: { id: { in: scopedDealIds }, workspaceId },
        data: { deletedAt: now },
      }),
      prisma.task.updateMany({
        where: { dealId: { in: scopedDealIds }, workspaceId, deletedAt: null },
        data: { deletedAt: now },
      }),
      prisma.note.updateMany({
        where: { dealId: { in: scopedDealIds }, workspaceId, deletedAt: null },
        data: { deletedAt: now },
      }),
    ])

    await createAuditLog({
      action: AuditAction.DELETE,
      entityType: "deal",
      entityId: "bulk",
      userId: auth.user.id,
      workspaceId,
      payload: { ids: scopedDealIds, count: scopedDealIds.length },
    })

    return NextResponse.json({ success: true, count: scopedDealIds.length })
  }

  if (action === "move") {
    if (!stageId) {
      return NextResponse.json({ error: "stageId is required for move action" }, { status: 400 })
    }

    const stage = await prisma.stage.findFirst({
      where: { id: stageId, workspaceId },
    })

    if (!stage) {
      return NextResponse.json({ error: "Stage not found" }, { status: 404 })
    }

    await prisma.deal.updateMany({
      where: { id: { in: scopedDealIds }, workspaceId },
      data: { 
        stageId,
        pipelineId: stage.pipelineId
      },
    })

    await createAuditLog({
      action: AuditAction.UPDATE,
      entityType: "deal",
      entityId: "bulk",
      userId: auth.user.id,
      workspaceId,
      payload: { ids: scopedDealIds, action: "move", stageId, pipelineId: stage.pipelineId },
    })

    return NextResponse.json({ success: true, count: scopedDealIds.length })
  }

  return NextResponse.json({ error: "Invalid action" }, { status: 400 })
})
