import { NextRequest, NextResponse } from "next/server"
import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { badRequest, forbidden, notFound } from "@/lib/server/responses"
import { getWorkspaceTimeZone } from "@/lib/server/services/analytics/workspace-time-zone"
import { dealService } from "@/lib/server/services/deal/deal.service"
import { parseDealBoardSearchParams } from "@/lib/server/services/deal/deal-board-query"
import { stageService } from "@/lib/server/services/stage/stage.service"
import { ensurePipelineScope, ensureStageScope } from "@/lib/server/pipeline-scope"

export const dynamic = "force-dynamic"

/**
 * GET /api/deals/kanban
 *  - har bir ustun alohida sahifalanadi (`limit` — ustun boshiga, default 50, max 100);
 *  - `stageId` + `cursor` — faqat shu ustunning keyingi sahifasi;
 *  - `showClosed=true` bo'lmasa won/lost bitimlar yuklanmaydi;
 *  - sana (period/dateField), manba, egasi, status filtrlari DB darajasida qo'llanadi —
 *    ustun sanog'i (`totalDeals`) va summalari (`totalsByCurrency`) shu filtrlar bilan.
 */
export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "deals", "view"))) {
    return forbidden("Missing permission: deals:view")
  }
  const canViewAllDeals = await hasPermissionForAuth(auth, "deals:view_all")

  const { searchParams } = new URL(req.url)
  const query = parseDealBoardSearchParams(searchParams, await getWorkspaceTimeZone(auth.workspace.id))

  if (!canViewAllDeals && query.ownerId && query.ownerId !== auth.user.id) {
    return forbidden("Forbidden: owner filter is not allowed")
  }
  const ownerId = canViewAllDeals ? query.ownerId : auth.user.id

  if (query.cursor && !query.stageId) {
    return badRequest("cursor faqat stageId bilan birga ishlatiladi")
  }

  if (query.pipelineId) {
    const pipelineScope = await ensurePipelineScope(auth, auth.workspace.id, query.pipelineId)
    if (pipelineScope.failure) {
      return pipelineScope.failure.status === 404
        ? notFound(pipelineScope.failure.error)
        : forbidden(pipelineScope.failure.error)
    }
  }

  if (query.stageId) {
    const stageScope = await ensureStageScope(auth, auth.workspace.id, query.stageId)
    if (stageScope.failure) {
      return stageScope.failure.status === 404
        ? notFound(stageScope.failure.error)
        : forbidden(stageScope.failure.error)
    }
    if (query.pipelineId && stageScope.value.pipelineId !== query.pipelineId) {
      return badRequest("Stage tanlangan pipeline ichida emas")
    }
  }

  if (!query.cursor) {
    await stageService.repairDeletedStageReferences(auth.workspace.id, query.pipelineId)
  }

  const board = await dealService.getKanbanBoard({
    workspaceId: auth.workspace.id,
    pipelineId: query.pipelineId,
    stageId: query.stageId,
    ownerId,
    branchId: query.branchId,
    leadSourceId: query.leadSourceId,
    search: query.search,
    status: query.status,
    showClosed: query.showClosed ?? false,
    dateRange: query.dateRange,
    cursor: query.cursor,
    limit: query.limit,
  })

  return NextResponse.json(board)
})
