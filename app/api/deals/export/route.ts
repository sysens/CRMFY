import { NextRequest, NextResponse } from "next/server"
import { checkPermission, hasPermissionForAuth } from "@/lib/server/permissions"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { checkExportRateLimit } from "@/lib/server/rate-limit"
import { logger } from "@/lib/server/logger"
import { emitEvent } from "@/lib/server/events"
import { getPeriodBoundaries } from "@/lib/server/services/dashboard/types"
import { dealExportService } from "@/lib/server/services/deal-export.service"
import { dealManagementService } from "@/lib/server/services/deal-management.service"

const LARGE_EXPORT_THRESHOLD = 5000

const INSENSITIVE_MODE = "insensitive" as const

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
  const ownerScope = canViewAllDeals ? undefined : userId
  const { searchParams } = new URL(req.url)
  const pipelineId = searchParams.get("pipelineId") || undefined
  const branchId = searchParams.get("branchId") || undefined
  const stageId = searchParams.get("stageId") || undefined
  const leadSourceId = searchParams.get("leadSourceId") || undefined
  const search = searchParams.get("search")?.trim()
  const showClosedParam = searchParams.get("showClosed")
  const showClosed =
    showClosedParam === "true" ? true : showClosedParam === "false" ? false : undefined
  const period = searchParams.get("period") || undefined
  const tzOffsetMinutesRaw = searchParams.get("tzOffsetMinutes")
  const tzOffsetMinutes = tzOffsetMinutesRaw ? Number(tzOffsetMinutesRaw) : 0
  const startDate = searchParams.get("startDate") || undefined
  const endDate = searchParams.get("endDate") || undefined

  const createdAtFilter =
    period && period !== "all"
      ? (() => {
          const range = getPeriodBoundaries(period, Number.isNaN(tzOffsetMinutes) ? 0 : tzOffsetMinutes, startDate, endDate)
          return { gte: range.start, lte: range.end }
        })()
      : undefined

  const where = dealManagementService.createExportQuery(workspaceId, {
    ownerScope,
    pipelineId,
    branchId,
    stageId,
    leadSourceId,
    search,
    showClosed,
    createdAtFilter,
  })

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
        error: `Export limit reached. You can export up to 10 times per minute. Please try again in ${Math.ceil((rateLimitResult.retryAfter || 60) / 60)} minutes.`,
        retryAfter: rateLimitResult.retryAfter,
      },
      { status: 429 }
    )
  }

  const totalCount = await dealManagementService.countExportDeals(workspaceId, {
    ownerScope,
    pipelineId,
    branchId,
    stageId,
    leadSourceId,
    search,
    showClosed,
    createdAtFilter,
  })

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
      "Content-Type": "text/csv",
      "Content-Disposition": `attachment; filename="deals-${workspaceId}-${Date.now()}.csv"`,
      "Transfer-Encoding": "chunked",
    },
  })
}
