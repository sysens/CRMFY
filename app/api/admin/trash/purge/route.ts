import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { PrismaClientKnownRequestError } from "@prisma/client/runtime/client"
import { prisma } from "@/lib/server/db"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { forbidden, badRequest, conflict } from "@/lib/server/responses"
import { requireRole } from "@/lib/server/tenant"
import { AuditAction, recordAuditLog } from "@/lib/server/audit-logger"
import { scheduleStoredFileCleanup } from "@/lib/server/stored-file-cleanup"
import { permanentlyDeleteTrashItems, isValidTrashType } from "@/lib/server/trash"
import { Role } from "@/lib/shared/workspace-role"

const purgeSchema = z.object({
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
  const parsed = purgeSchema.safeParse(body)

  if (!parsed.success) {
    return badRequest("Invalid body")
  }

  const { itemIds, type } = parsed.data

  if (!isValidTrashType(type)) {
    return badRequest("Invalid type")
  }

  const workspaceId = auth.workspace.id

  // O'chirish va audit yozuvi bitta tranzaksiyada: audit yozilmasa o'chirish ham bekor bo'ladi.
  const result = await prisma.$transaction(async (tx: TransactionClient) => {
    const purgeResult = await permanentlyDeleteTrashItems(tx, type, itemIds, workspaceId)

    if (purgeResult.count > 0 || purgeResult.skipped.length > 0) {
      await recordAuditLog({
        action: AuditAction.PURGE,
        entityType: type,
        entityId: itemIds.length === 1 ? itemIds[0] : "bulk-purge",
        userId: auth.user.id,
        workspaceId,
        req,
        payload: {
          requestedIds: itemIds,
          type,
          count: purgeResult.count,
          skipped: purgeResult.skipped,
        },
      }, { db: tx, strict: true })
    }

    return purgeResult
  }).catch((error: unknown) => {
    // Umumiy handler P2003 ni "Bog'liq yozuv topilmadi" deb ko'rsatadi — bu yerda sabab aksincha
    if (error instanceof PrismaClientKnownRequestError && error.code === "P2003") return null
    throw error
  })

  if (!result) {
    return conflict(
      "Butunlay o'chirib bo'lmaydi: bu elementga bog'langan yozuvlar bor. Bog'langan bitim, lid, vazifa, eslatma va arizalarni, jumladan savatchadagilarini ham, avval butunlay o'chiring. Suhbati, to'lovi yoki hujjati bor element savatchada qoladi."
    )
  }

  await scheduleStoredFileCleanup(workspaceId, result.fileKeys)

  if (result.count === 0 && result.skipped.length > 0) {
    return conflict(
      type === "contact"
        ? "Butunlay o'chirib bo'lmaydi: bu kontaktda arizalar bor va ular ham o'chib ketardi. Kontakt savatchada qoldirildi."
        : "Butunlay o'chirib bo'lmaydi: bu element hali bitimlar, veb-formalar, lidlar yoki avtomatlashtirish qoidalari tomonidan ishlatilmoqda. Avval ularni boshqa voronka/bosqichga ko'chiring yoki o'chiring."
    )
  }

  return NextResponse.json({ success: true, count: result.count, skipped: result.skipped })
})
