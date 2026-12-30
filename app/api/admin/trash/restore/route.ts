import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { bumpDashboardCacheVersion, invalidateCache } from "@/lib/server/cache"
import { prisma } from "@/lib/server/db"
import { invalidateEntityCache } from "@/lib/server/db/cache"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { forbidden, badRequest } from "@/lib/server/responses"
import { requireRole } from "@/lib/server/tenant"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { invalidateDealCaches } from "@/lib/server/services/deal/deal.service"
import { restoreTrashItems, isValidTrashType, TrashRestoreBlockedError } from "@/lib/server/trash"
import { Role } from "@/lib/shared/workspace-role"

const restoreSchema = z.object({
  itemIds: z.array(z.string()).min(1).max(100),
  type: z.string().min(1),
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  try {
    requireRole(auth, Role.admin)
  } catch {
    return forbidden()
  }

  const body = await req.json().catch(() => null)
  const parsed = restoreSchema.safeParse(body)

  if (!parsed.success) {
    return badRequest("Invalid body")
  }

  const { itemIds, type } = parsed.data

  if (!isValidTrashType(type)) {
    return badRequest("Invalid type")
  }

  const workspaceId = auth.workspace.id

  try {
    const result = await prisma.$transaction(async (tx: TransactionClient) => {
      const updateResult = await restoreTrashItems(tx, type, itemIds, workspaceId)

      // Element allaqachon tiklangan yoki butunlay o'chirilgan bo'lsa (count 0) jurnalga yozilmaydi
      if (updateResult.count > 0) {
        await createAuditLog({
          action: AuditAction.RESTORE,
          entityType: type,
          entityId: itemIds.length === 1 ? itemIds[0] : "bulk-restore",
          userId: auth.user.id,
          workspaceId,
          req,
          payload: { requestedIds: itemIds, type, count: updateResult.count }
        }, { db: tx, strict: true })
      }

      return updateResult
    })

    if (result.count > 0) {
      // Voronkalar ro'yxati bosqichlari bilan 30 daqiqa, kontakt va bitimlar 5 daqiqa keshlanadi —
      // tiklangan element darhol ko'rinsin
      if (type === "pipeline" || type === "stage") {
        await invalidateCache(`pipelines:${workspaceId}`)
      } else if (type === "contact") {
        await invalidateEntityCache("contacts", workspaceId)
      } else if (type === "deal") {
        await invalidateDealCaches(workspaceId, itemIds)
      }
      await bumpDashboardCacheVersion(workspaceId)
    }

    return NextResponse.json({ success: true, count: result.count })
  } catch (error) {
    if (error instanceof TrashRestoreBlockedError) {
      return NextResponse.json(
        { error: error.message, code: "CONFLICT", blockedIds: error.blockedIds },
        { status: 409 }
      )
    }
    throw error
  }
})
