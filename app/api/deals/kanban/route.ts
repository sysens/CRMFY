import { NextRequest, NextResponse } from "next/server"
import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { forbidden } from "@/lib/server/responses"
import { dealService } from "@/lib/server/services/deal/deal.service"
import { stageService } from "@/lib/server/services/stage/stage.service"

export const dynamic = "force-dynamic"

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "deals", "view"))) {
    return forbidden("Missing permission: deals:view")
  }
  const canViewAllDeals = await hasPermissionForAuth(auth, "deals:view_all")

  const { searchParams } = new URL(req.url)
  const pipelineId = searchParams.get("pipelineId") || undefined
  const search = searchParams.get("search")?.trim()
  const ownerIdParam = searchParams.get("ownerId") || undefined
  if (!canViewAllDeals && ownerIdParam && ownerIdParam !== auth.user.id) {
    return forbidden("Forbidden: owner filter is not allowed")
  }
  const ownerId = canViewAllDeals ? ownerIdParam : auth.user.id
  const branchId = searchParams.get("branchId") || undefined
  const cursor = searchParams.get("cursor") || undefined
  const limitRaw = Number(searchParams.get("limit") || "50")
  const limit =
    Number.isFinite(limitRaw) && limitRaw > 0
      ? Math.min(Math.trunc(limitRaw), 100)
      : 50
  const stageId = searchParams.get("stageId") || undefined
  const showClosedParam = searchParams.get("showClosed")
  const showClosed =
    showClosedParam === "true" ? true : showClosedParam === "false" ? false : undefined

  await stageService.repairDeletedStageReferences(auth.workspace.id, pipelineId)

  const { columns, hasMore, nextCursor } = await dealService.getKanbanBoard({
    workspaceId: auth.workspace.id,
    pipelineId,
    search,
    ownerId,
    branchId,
    cursor,
    limit,
    stageId,
    showClosed,
  })

  return NextResponse.json({
    columns,
    nextCursor,
    hasMore,
  })
})
