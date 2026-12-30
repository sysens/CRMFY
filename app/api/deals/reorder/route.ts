import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { dealManagementService } from "@/lib/server/services/deal-management.service"
import { findBulkAccessRows } from "@/lib/server/services/deal/deal.repository"

export const dynamic = "force-dynamic"

const MAX_REORDER_ITEMS = 500

const reorderSchema = z.object({
  stageId: z.string().trim().min(1),
  orderedIds: z.array(z.string().trim().min(1)).min(1).max(MAX_REORDER_ITEMS),
})

/**
 * POST /api/deals/reorder — ustun ichidagi tartibni bitta tranzaksiyada saqlaydi.
 * Faqat `boardOrder` o'zgaradi; egasi/orgUnit hech qachon "claim" qilinmaydi.
 */
export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "deals", "edit"))) {
    return NextResponse.json({ error: "Missing permission: deals:edit" }, { status: 403 })
  }

  const parsed = reorderSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const orderedIds = Array.from(new Set(parsed.data.orderedIds))
  if (orderedIds.length !== parsed.data.orderedIds.length) {
    return NextResponse.json({ error: "orderedIds takrorlanmasligi kerak" }, { status: 400 })
  }

  const workspaceId = auth.workspace.id
  const rows = await findBulkAccessRows(workspaceId, orderedIds)
  if (rows.length !== orderedIds.length) {
    return NextResponse.json({ error: "Bitimlardan biri topilmadi" }, { status: 404 })
  }

  const canEditAll = await hasPermissionForAuth(auth, "deals:edit_all")
  if (!canEditAll && rows.some((row) => row.ownerId !== auth.user.id)) {
    return NextResponse.json(
      { error: "Ustunda boshqa xodimlarning bitimlari bor. Tartibni faqat barcha bitimlarni tahrirlash huquqi bor xodim o'zgartira oladi" },
      { status: 403 }
    )
  }

  try {
    const result = await dealManagementService.reorderDeals(auth, parsed.data.stageId, orderedIds)
    return NextResponse.json({ success: true, count: result.count })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Tartibni saqlab bo'lmadi"
    if (message === "deal_reorder_mismatch") {
      return NextResponse.json({ error: "Barcha bitimlar shu bosqichda bo'lishi kerak" }, { status: 400 })
    }
    if (message === "Stage not found") {
      return NextResponse.json({ error: "Bosqich topilmadi" }, { status: 404 })
    }
    if (message.startsWith("Forbidden")) {
      return NextResponse.json({ error: message }, { status: 403 })
    }
    throw error
  }
})
