import { NextRequest, NextResponse } from "next/server"
import { checkPermission, hasPermissionForAuth } from "@/lib/server/permissions"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { checkExportRateLimit } from "@/lib/server/rate-limit"
import { logger } from "@/lib/server/logger"
import { emitEvent } from "@/lib/server/events"
import { getWorkspaceTimeZone } from "@/lib/server/services/analytics/workspace-time-zone"
import { dealExportService } from "@/lib/server/services/deal-export.service"
import { dealManagementService, type DealExportFilterInput } from "@/lib/server/services/deal-management.service"
import { parseDealBoardSearchParams } from "@/lib/server/services/deal/deal-board-query"
import { ensurePipelineScope, ensureStageScope } from "@/lib/server/pipeline-scope"

const LARGE_EXPORT_THRESHOLD = 5000

export async function GET(req: NextRequest) {
  const check = await checkPermission(req, "deals:export")
  if (check.error) return NextResponse.json({ error: check.error }, { status: check.status })
  const { auth } = check

  if (!auth || !auth.workspace || !auth.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const workspaceId = auth.workspace.id
  const userId = auth.user.id
  const canViewAllDeals = await hasPermissionForAuth(auth, "deals:view_all")
  const { searchParams } = new URL(req.url)
  // Kanban bilan bir xil filtrlar va bir xil where-builder
  const query = parseDealBoardSearchParams(searchParams, await getWorkspaceTimeZone(workspaceId))

  if (!canViewAllDeals && query.ownerId && query.ownerId !== userId) {
    return NextResponse.json({ error: "Forbidden: owner filter is not allowed" }, { status: 403 })
  }

  if (query.pipelineId) {
    const pipelineScope = await ensurePipelineScope(auth, workspaceId, query.pipelineId)
    if (pipelineScope.failure) {
      return NextResponse.json({ error: pipelineScope.failure.error }, { status: pipelineScope.failure.status })
    }
  }
  if (query.stageId) {
    const stageScope = await ensureStageScope(auth, workspaceId, query.stageId)
    if (stageScope.failure) {
      return NextResponse.json({ error: stageScope.failure.error }, { status: stageScope.failure.status })
    }
  }

  const exportFilters: DealExportFilterInput = {
    pipelineId: query.pipelineId,
    stageId: query.stageId,
    ownerId: canViewAllDeals ? query.ownerId : userId,
    branchId: query.branchId,
    leadSourceId: query.leadSourceId,
    search: query.search,
    status: query.status,
    // Eksportda default — barcha (yopilganlar ham), aniq showClosed=false bo'lsa — faqat ochiqlar
    showClosed: query.showClosed ?? true,
    dateRange: query.dateRange,
  }

  const where = dealManagementService.createExportQuery(workspaceId, exportFilters)

  const rateLimitResult = await checkExportRateLimit(`${userId}:${workspaceId}`)
  if (!rateLimitResult.allowed) {
    await createAuditLog({
      action: AuditAction.READ,
      entityType: "deal",
      entityId: "export_blocked",
      payload: { 
        reason: "rate_limit_exceeded",
        remaining: rateLimitResult.remaining,
        retryAfter: rateLimitResult.retryAfter,
      },
      userId,
      workspaceId,
    })

    logger.warn({
      type: "security_event",
      event: "export_rate_limit_exceeded",
      userId,
      workspaceId,
      entityType: "deals",
    })

    return NextResponse.json(
      { 
        error: `Eksport juda ko'p so'raldi. ${Math.ceil((rateLimitResult.retryAfter || 60) / 60)} daqiqadan keyin qayta urinib ko'ring.`,
        retryAfter: rateLimitResult.retryAfter,
      },
      { status: 429 }
    )
  }

  const totalCount = await dealManagementService.countExportDeals(workspaceId, exportFilters)

  await createAuditLog({
    action: AuditAction.READ,
    entityType: "deal",
    entityId: "export_started",
    payload: { 
      expectedCount: totalCount,
      exportType: "csv",
      initiatedAt: new Date().toISOString(),
    },
    userId,
    workspaceId,
  })

  if (totalCount >= LARGE_EXPORT_THRESHOLD) {
    logger.warn({
      type: "security_alert",
      event: "large_export_detected",
      userId,
      userName: auth.user.name || auth.user.email,
      workspaceId,
      dealCount: totalCount,
      threshold: LARGE_EXPORT_THRESHOLD,
    })

    await emitEvent({
        name: "admin.alert",
        workspaceId,
        entityType: "deal",
        entityId: "export",
        payload: {
        type: "large_export",
        severity: "warning",
        title: "Large Deals Export Detected",
        message: `User ${auth.user.name || auth.user.email} initiated export of ${totalCount} deals`,
        metadata: {
          userId,
          userName: auth.user.name,
          userEmail: auth.user.email,
          dealCount: totalCount,
          timestamp: new Date().toISOString(),
        },
      },
    })

    const admins = await dealManagementService.findExportAdmins(workspaceId, userId)
    await dealManagementService.notifyExportAdmins(
      workspaceId,
      admins.map((admin) => admin.userId),
      `${auth.user.name || auth.user.email} is exporting ${totalCount} deals`
    )
  }
  const stream = dealExportService.createCsvStream({
    workspaceId,
    userId,
    where,
  })

  return new NextResponse(stream, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="deals-${workspaceId}-${Date.now()}.csv"`,
      "Transfer-Encoding": "chunked",
    },
  })
}
