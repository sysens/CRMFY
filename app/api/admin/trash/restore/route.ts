import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { forbidden, badRequest } from "@/lib/server/responses"
import { requireRole } from "@/lib/server/tenant"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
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

      await createAuditLog({
        action: AuditAction.RESTORE,
        entityType: type,
        entityId: "bulk-restore",
        userId: auth.user.id,
        workspaceId,
        payload: { restoredIds: itemIds, type }
      }, { db: tx, strict: true })

      return updateResult
    })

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
