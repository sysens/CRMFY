import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/server/db"
import { checkPermission, hasPermissionForAuth } from "@/lib/server/permissions"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { checkExportRateLimit } from "@/lib/server/rate-limit"
import { logger } from "@/lib/server/logger"
import { createNotifications } from "@/lib/server/notifications"
import { emitEvent } from "@/lib/server/events"
import { escapeCsvCell } from "@/lib/shared/csv"
import { buildContactSearchWhere } from "@/lib/server/contact-search"
import { formatZonedDateTime } from "@/lib/server/services/analytics/time-zone"
import { getWorkspaceTimeZone } from "@/lib/server/services/analytics/workspace-time-zone"
import { queryBooleanSchema } from "@/lib/validations/schemas"
import type { Prisma } from "@prisma/client"

const LARGE_EXPORT_THRESHOLD = 5000

interface ExportWorkspaceAdminRow {
  userId: string
}

interface ExportContactRow {
  id: string
  name: string | null
  email: string | null
  phone: string | null
  createdAt: Date
  leadSource: {
    name: string
  } | null
  owner: {
    name: string | null
    email: string
  } | null
}

export async function GET(req: NextRequest) {
  const check = await checkPermission(req, "contacts:export")
  if (check.error) return NextResponse.json({ error: check.error }, { status: check.status })
  const { auth } = check

  if (!auth || !auth.workspace || !auth.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const workspaceId = auth.workspace.id
  const userId = auth.user.id
  const canViewAllContacts = await hasPermissionForAuth(auth, "contacts:view_all")
  const { searchParams } = new URL(req.url)
  const requestedOwnerId = searchParams.get("ownerId")?.trim() || undefined
  if (!canViewAllContacts && requestedOwnerId && requestedOwnerId !== userId) {
    return NextResponse.json({ error: "Missing permission: contacts:view_all" }, { status: 403 })
  }
  const ownerScope = canViewAllContacts ? requestedOwnerId : userId
  const q = searchParams.get("q")?.trim()
  const leadSourceId = searchParams.get("leadSourceId")?.trim() || undefined
  const includeArchived = queryBooleanSchema.catch(false).parse(searchParams.get("includeArchived") ?? "false")

  // Ro'yxat (GET /api/contacts) bilan bir xil filtrlar
  const exportWhere: Prisma.ContactWhereInput = {
    workspaceId,
    deletedAt: null,
    ...(ownerScope ? { ownerId: ownerScope } : {}),
    ...(leadSourceId ? { leadSourceId } : {}),
    ...(includeArchived ? {} : { archivedAt: null }),
    ...(q ? buildContactSearchWhere(q) : {}),
  }

  const rateLimitResult = await checkExportRateLimit(`${userId}:${workspaceId}`)
  if (!rateLimitResult.allowed) {
    await createAuditLog({
      action: AuditAction.READ,
      entityType: "contact",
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
      remaining: rateLimitResult.remaining,
    })

    return NextResponse.json(
      { 
        error: `Eksport juda ko'p so'raldi. ${Math.ceil((rateLimitResult.retryAfter || 60) / 60)} daqiqadan keyin qayta urinib ko'ring.`,
        retryAfter: rateLimitResult.retryAfter,
      },
      { status: 429 }
    )
  }

  const totalCount = await prisma.contact.count({ where: exportWhere })

  await createAuditLog({
    action: AuditAction.READ,
    entityType: "contact",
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
      contactCount: totalCount,
      threshold: LARGE_EXPORT_THRESHOLD,
    })

    await emitEvent({
        name: "admin.alert",
        workspaceId,
        entityType: "contact",
        entityId: "export",
        payload: {
        type: "large_export",
        severity: "warning",
        title: "Large Data Export Detected",
        message: `User ${auth.user.name || auth.user.email} initiated export of ${totalCount} contacts`,
        metadata: {
          userId,
          userName: auth.user.name,
          userEmail: auth.user.email,
          contactCount: totalCount,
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
      })) as ExportWorkspaceAdminRow[]

    if (admins.length > 0) {
      await createNotifications(
        admins.map((admin: ExportWorkspaceAdminRow) => ({
          userId: admin.userId,
          workspaceId,
          type: "security_alert",
          title: "Large Data Export",
          body: `${auth.user.name || auth.user.email} is exporting ${totalCount} contacts`,
          link: "/admin/audit",
        }))
      )
    }
  }

  const headers = ["ID", "Ism", "Email", "Telefon", "Manba", "Mas'ul", "Yaratilgan sana"]
  const timeZone = await getWorkspaceTimeZone(workspaceId)
  const encoder = new TextEncoder()
  let exportedCount = 0
  const exportStartTime = Date.now()

  const stream = new ReadableStream({
    async start(controller) {
      try {
        // BOM: Excel faylni UTF-8 deb ochsin, aks holda kirill va ʻ harflari buziladi
        controller.enqueue(
          encoder.encode("\uFEFF" + headers.map((cell) => escapeCsvCell(cell)).join(",") + "\n")
        )

        let cursor: string | null = null
        const take = 1000

        while (true) {
          // Keyset sahifalash (createdAt desc, id desc) — eksport paytida yangi kontakt
          // qo'shilsa ham dublikat/tushib qolish bo'lmaydi
          const contacts = (await prisma.contact.findMany({
            where: exportWhere,
            include: { leadSource: true, owner: { select: { name: true, email: true } } },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
            take,
          })) as ExportContactRow[]

          if (contacts.length === 0) break

          const chunk = contacts
            .map((contact: ExportContactRow) => {
              const row = [
                contact.id,
                contact.name || "",
                contact.email || "",
                contact.phone || "",
                contact.leadSource?.name || "",
                contact.owner?.name || contact.owner?.email || "",
                formatZonedDateTime(contact.createdAt, timeZone),
              ]
              return row.map((cell) => escapeCsvCell(cell)).join(",")
            })
            .join("\n") + "\n"

          controller.enqueue(encoder.encode(chunk))
          cursor = contacts[contacts.length - 1]?.id ?? null
          exportedCount += contacts.length
          if (contacts.length < take || !cursor) break
        }

        const exportDuration = Date.now() - exportStartTime

        await createAuditLog({
          action: AuditAction.READ,
          entityType: "contact",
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
          event: "contacts_exported",
          userId,
          workspaceId,
          count: exportedCount,
          durationMs: exportDuration,
        })

        controller.close()
      } catch (error) {
        logger.error({ err: error }, "Export stream error")

        await createAuditLog({
          action: AuditAction.READ,
          entityType: "contact",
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
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="contacts-${workspaceId}-${Date.now()}.csv"`,
      "Transfer-Encoding": "chunked",
    },
  })
}
