import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/server/db"
import { getAuth } from "@/lib/server/auth"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
const MAX_BULK_ITEMS = 100

const bulkSchema = z.object({
  ids: z.array(z.string()).min(1).max(MAX_BULK_ITEMS),
  action: z.enum(["delete", "move"]),
  stageId: z.string().optional(),
})

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })

  const body = await req.json().catch(() => ({}))
  const parsed = bulkSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const { ids, action, stageId } = parsed.data
  const workspaceId = auth.workspace.id
  const requiredAction = action === "delete" ? "delete" : "edit"
  const allowed = await hasResourceActionForAuth(auth, "deals", requiredAction)
  if (!allowed) {
    return NextResponse.json({ error: `Missing permission: deals:${requiredAction}` }, { status: 403 })
  }

  if (action === "delete") {
    const now = new Date()
    // Soft delete deals and their related tasks/notes
    await prisma.$transaction([
      prisma.deal.updateMany({
        where: { id: { in: ids }, workspaceId },
        data: { deletedAt: now },
      }),
      prisma.task.updateMany({
        where: { dealId: { in: ids }, workspaceId, deletedAt: null },
        data: { deletedAt: now },
      }),
      prisma.note.updateMany({
        where: { dealId: { in: ids }, workspaceId, deletedAt: null },
        data: { deletedAt: now },
      }),
    ])

    await createAuditLog({
      action: AuditAction.DELETE,
      entityType: "deal",
      entityId: "bulk",
      userId: auth.user.id,
      workspaceId,
      payload: { ids, count: ids.length },
    })

    return NextResponse.json({ success: true, count: ids.length })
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
      where: { id: { in: ids }, workspaceId },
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
      payload: { ids, action: "move", stageId, pipelineId: stage.pipelineId },
    })

    return NextResponse.json({ success: true, count: ids.length })
  }

  return NextResponse.json({ error: "Invalid action" }, { status: 400 })
}
