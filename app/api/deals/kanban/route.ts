import { NextRequest, NextResponse } from "next/server"
import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { badRequest, forbidden, notFound } from "@/lib/server/responses"
import { dealService } from "@/lib/server/services/deal/deal.service"
import { stageService } from "@/lib/server/services/stage/stage.service"
import { getPeriodBoundaries } from "@/lib/server/services/dashboard/types"
import { ensurePipelineScope, ensureStageScope } from "@/lib/server/pipeline-scope"

export const dynamic = "force-dynamic"

type KanbanDeal = {
  id: string
  createdAt: Date
  closedAt: Date | null
  valueCents: number
}

type KanbanColumn = {
  id: string
  deals: KanbanDeal[]
  totalDeals: number
  totalValue: number
}

function parseIsoDateOnly(value: string | null): string | null {
  if (!value) return null
  const trimmed = value.trim()
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : null
}

function filterColumnsByDateRange(
  columns: KanbanColumn[],
  start: Date,
  end: Date,
  dateField: "createdAt" | "closedAt"
): KanbanColumn[] {
  return columns.map((column: KanbanColumn) => {
    const deals = column.deals.filter((deal: KanbanDeal) => {
      const rawDate = dateField === "closedAt" ? deal.closedAt : deal.createdAt
      if (!rawDate) return false
      const effectiveDate = new Date(rawDate)
      return effectiveDate >= start && effectiveDate <= end
    })
    return {
      ...column,
      deals,
      totalDeals: deals.length,
      totalValue: deals.reduce((sum: number, deal: KanbanDeal) => sum + deal.valueCents, 0),
    }
  })
}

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
  const period = searchParams.get("period") || undefined
  const tzOffsetMinutesRaw = searchParams.get("tzOffsetMinutes")
  const tzOffsetMinutes = tzOffsetMinutesRaw ? Number(tzOffsetMinutesRaw) : 0
  const customStartDate = parseIsoDateOnly(searchParams.get("startDate"))
  const customEndDate = parseIsoDateOnly(searchParams.get("endDate"))
  const status = searchParams.get("status") || undefined
  const dateField = searchParams.get("dateField") === "closedAt" ? "closedAt" : "createdAt"
  const showClosedParam = searchParams.get("showClosed")
  const showClosed =
    showClosedParam === "true" ? true : showClosedParam === "false" ? false : undefined

  if (pipelineId) {
    const pipelineScope = await ensurePipelineScope(auth, auth.workspace.id, pipelineId)
    if (pipelineScope.failure) {
      return pipelineScope.failure.status === 404
        ? notFound(pipelineScope.failure.error)
        : forbidden(pipelineScope.failure.error)
    }
  }

  if (stageId) {
    const stageScope = await ensureStageScope(auth, auth.workspace.id, stageId)
    if (stageScope.failure) {
      return stageScope.failure.status === 404
        ? notFound(stageScope.failure.error)
        : forbidden(stageScope.failure.error)
    }
    if (pipelineId && stageScope.value.pipelineId !== pipelineId) {
      return badRequest("Stage tanlangan pipeline ichida emas")
    }
  }

  const hasDateWindow = Boolean(period && period !== "all")
  const effectiveLimit = hasDateWindow ? Math.max(limit, 1000) : limit
  const periodBoundaries =
    hasDateWindow && period
      ? getPeriodBoundaries(period, Number.isNaN(tzOffsetMinutes) ? 0 : tzOffsetMinutes, customStartDate ?? undefined, customEndDate ?? undefined)
      : null

  await stageService.repairDeletedStageReferences(auth.workspace.id, pipelineId)

  const { columns, hasMore, nextCursor } = await dealService.getKanbanBoard({
    workspaceId: auth.workspace.id,
    pipelineId,
    search,
    ownerId,
    branchId,
    cursor,
    limit: effectiveLimit,
    stageId,
    status,
    showClosed,
  })

  const filteredColumns = periodBoundaries
    ? filterColumnsByDateRange(columns as KanbanColumn[], periodBoundaries.start, periodBoundaries.end, dateField)
    : columns

  const filteredDealCount = filteredColumns.reduce(
    (sum: number, column: KanbanColumn) => sum + column.deals.length,
    0
  )

  return NextResponse.json({
    columns: filteredColumns,
    nextCursor: hasDateWindow ? null : nextCursor,
    hasMore: hasDateWindow ? filteredDealCount >= effectiveLimit : hasMore,
  })
})
