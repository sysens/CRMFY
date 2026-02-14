import { NextRequest, NextResponse } from "next/server"
import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import { forbidden } from "@/lib/server/responses"
import { dealService } from "@/lib/server/services/deal/deal.service"

export const dynamic = "force-dynamic"

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const canViewDeals = await hasPermissionForAuth(auth, "deals:view_all")
  if (!canViewDeals) {
    return forbidden()
  }

  const { searchParams } = new URL(req.url)
  const pipelineId = searchParams.get("pipelineId") || undefined
  const search = searchParams.get("search")?.trim()
  const ownerId = searchParams.get("ownerId") || undefined
  const branchId = searchParams.get("branchId") || undefined
  const cursor = searchParams.get("cursor") || undefined
  const limit = Math.min(parseInt(searchParams.get("limit") || "50", 10), 100)
  const stageId = searchParams.get("stageId") || undefined
  const showClosedParam = searchParams.get("showClosed")
  const showClosed =
    showClosedParam === "true" ? true : showClosedParam === "false" ? false : undefined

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
