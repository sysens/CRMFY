import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/server/db"
import { checkPermission, hasPermissionForAuth } from "@/lib/server/permissions"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { checkExportRateLimit } from "@/lib/server/rate-limit"
import { logger } from "@/lib/server/logger"
import { emitEvent } from "@/lib/server/events"
import { getPeriodBoundaries } from "@/lib/server/services/dashboard/types"
import { escapeCsvCell } from "@/lib/shared/csv"
import { StageType } from "@/lib/shared/prisma-enums"

const LARGE_EXPORT_THRESHOLD = 5000

interface ExportDealAdminRow {
  userId: string
}

interface ExportDealRow {
  id: string
  title: string
  valueCents: number
  currency: string
  status: string
  priority: string
  createdAt: Date
  pipeline: { name: string } | null
  stage: { name: string } | null
  contact: { name: string | null; email: string | null } | null
  owner: { name: string | null; email: string } | null
}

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

  const where = {
    workspaceId,
    deletedAt: null,
    ...(ownerScope ? { ownerId: ownerScope } : {}),
    ...(pipelineId ? { pipelineId } : {}),
    ...(branchId ? { branchId } : {}),
    ...(stageId ? { stageId } : {}),
    ...(leadSourceId ? { contact: { is: { leadSourceId } } } : {}),
    ...(createdAtFilter ? { createdAt: createdAtFilter } : {}),
    ...(showClosed === false ? { stage: { stageType: StageType.normal } } : {}),
    ...(search
      ? {
          OR: [
            { title: { contains: search, mode: INSENSITIVE_MODE } },
            { contact: { is: { name: { contains: search, mode: INSENSITIVE_MODE } } } },
            { contact: { is: { email: { contains: search, mode: INSENSITIVE_MODE } } } },
            { contact: { is: { phone: { contains: search, mode: INSENSITIVE_MODE } } } },
            { owner: { is: { name: { contains: search, mode: INSENSITIVE_MODE } } } },
            { owner: { is: { email: { contains: search, mode: INSENSITIVE_MODE } } } },
          ],
        }
      : {}),
  }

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

  const totalCount = await prisma.deal.count({
    where,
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

      const admins = (await prisma.workspaceMember.findMany({
        where: {
          workspaceId,
          role: "admin",
          userId: { not: userId },
        },
        include: { user: { select: { id: true, email: true } } },
      })) as ExportDealAdminRow[]

    if (admins.length > 0) {
      await prisma.notification.createMany({
        data: admins.map((admin: ExportDealAdminRow) => ({
          userId: admin.userId,
          workspaceId,
          type: "security_alert",
          title: "Large Data Export",
          body: `${auth.user.name || auth.user.email} is exporting ${totalCount} deals`,
        })),
      })
    }
  }

  const headers = [
    "ID",
    "Title",
    "Value",
    "Currency",
    "Status",
    "Priority",
    "Pipeline",
    "Stage",
    "Contact",
    "Owner",
    "Created At",
  ]

  const encoder = new TextEncoder()
  let exportedCount = 0
  const exportStartTime = Date.now()

  const stream = new ReadableStream({
    async start(controller) {
      try {
        controller.enqueue(encoder.encode(headers.join(",") + "\n"))

        let skip = 0
        const take = 1000

        while (true) {
          const deals = (await prisma.deal.findMany({
            where,
            include: {
              pipeline: { select: { name: true } },
              stage: { select: { name: true } },
              contact: { select: { name: true, email: true } },
              owner: { select: { name: true, email: true } },
            },
            orderBy: { createdAt: "desc" },
            skip,
            take,
          })) as unknown as ExportDealRow[]

          if (deals.length === 0) break

          const chunk = deals
            .map((deal: ExportDealRow) => {
              const row = [
                deal.id,
                deal.title,
                deal.valueCents / 100,
                deal.currency,
                deal.status,
                deal.priority,
                deal.pipeline?.name || "",
                deal.stage?.name || "",
                deal.contact?.name || deal.contact?.email || "",
                deal.owner?.name || deal.owner?.email || "",
                deal.createdAt.toISOString(),
              ]
              return row.map((cell) => escapeCsvCell(cell)).join(",")
            })
            .join("\n") + "\n"

          controller.enqueue(encoder.encode(chunk))
          skip += take
          exportedCount += deals.length
        }

        const exportDuration = Date.now() - exportStartTime

        await createAuditLog({
          action: AuditAction.EXPORT,
          entityType: "deal",
          entityId: "export_completed",
          payload: { 
            count: exportedCount,
            durationMs: exportDuration,
            completedAt: new Date().toISOString(),
          },
          userId,
          workspaceId,
        })

        logger.info({
          type: "business_event",
          event: "deals_exported",
          userId,
          workspaceId,
          count: exportedCount,
          durationMs: exportDuration,
        })

        controller.close()
      } catch (error) {
        logger.error({ err: error }, "Deals export stream error")

        await createAuditLog({
          action: AuditAction.EXPORT,
          entityType: "deal",
          entityId: "export_failed",
          payload: { 
            error: error instanceof Error ? error.message : "Unknown error",
            exportedBeforeError: exportedCount,
          },
          userId,
          workspaceId,
        })

        controller.error(error)
      }
    },
  })

  return new NextResponse(stream, {
    headers: {
      "Content-Type": "text/csv",
      "Content-Disposition": `attachment; filename="deals-${workspaceId}-${Date.now()}.csv"`,
      "Transfer-Encoding": "chunked",
    },
  })
}
