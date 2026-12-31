import type { Prisma } from "@prisma/client"
import { DEAL_PRIORITY_LABELS, DEAL_STATUS_LABELS, type DealPriority, type DealStatus } from "@/lib/constants"
import { logger } from "@/lib/server/logger"
import { escapeCsvCell } from "@/lib/shared/csv"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { formatZonedDateTime } from "@/lib/server/services/analytics/time-zone"
import { getWorkspaceTimeZone } from "@/lib/server/services/analytics/workspace-time-zone"
import * as repository from "@/lib/server/services/deal/deal.repository"

type ExportDealRow = {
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

interface DealExportStreamInput {
  workspaceId: string
  userId: string
  where: Prisma.DealWhereInput
}

export class DealExportService {
  createCsvStream(input: DealExportStreamInput) {
    const headers = [
      "ID",
      "Bitim nomi",
      "Qiymat",
      "Valyuta",
      "Holat",
      "Ustuvorlik",
      "Voronka",
      "Bosqich",
      "Kontakt",
      "Mas'ul",
      "Yaratilgan sana",
    ]

    const encoder = new TextEncoder()
    let exportedCount = 0
    const exportStartTime = Date.now()

    return new ReadableStream({
      async start(controller) {
        try {
          const timeZone = await getWorkspaceTimeZone(input.workspaceId)
          // BOM: Excel faylni UTF-8 deb ochishi uchun
          controller.enqueue(encoder.encode("\uFEFF" + headers.join(",") + "\n"))

          // Keyset (cursor) sahifalash: eksport davomida yangi bitim qo'shilsa ham
          // qatorlar takrorlanmaydi yoki tushib qolmaydi (offset'dan farqli).
          let cursor: string | null = null
          const take = 1000

          while (true) {
            const deals = (await repository.findDealExportChunkAfter(input.where, cursor, take)) as ExportDealRow[]

            if (deals.length === 0) {
              break
            }

            const chunk = deals
              .map((deal) => {
                const row = [
                  deal.id,
                  deal.title,
                  deal.valueCents / 100,
                  deal.currency,
                  DEAL_STATUS_LABELS[deal.status as DealStatus] ?? deal.status,
                  DEAL_PRIORITY_LABELS[deal.priority as DealPriority] ?? deal.priority,
                  deal.pipeline?.name || "",
                  deal.stage?.name || "",
                  deal.contact?.name || deal.contact?.email || "",
                  deal.owner?.name || deal.owner?.email || "",
                  formatZonedDateTime(deal.createdAt, timeZone),
                ]
                return row.map((cell) => escapeCsvCell(cell)).join(",")
              })
              .join("\n") + "\n"

            controller.enqueue(encoder.encode(chunk))
            cursor = deals[deals.length - 1].id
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
            userId: input.userId,
            workspaceId: input.workspaceId,
          })

          logger.info({
            type: "business_event",
            event: "deals_exported",
            userId: input.userId,
            workspaceId: input.workspaceId,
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
            userId: input.userId,
            workspaceId: input.workspaceId,
          })

          controller.error(error)
        }
      },
    })
  }
}

export const dealExportService = new DealExportService()
