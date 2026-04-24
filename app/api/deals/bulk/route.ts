import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { dealManagementService } from "@/lib/server/services/deal-management.service"
const MAX_BULK_ITEMS = 100

type BulkDealRow = {
  id: string
  ownerId: string | null
}

const bulkSchema = z.object({
  ids: z.array(z.string()).min(1).max(MAX_BULK_ITEMS),
  action: z.enum(["delete", "move"]),
  stageId: z.string().optional(),
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const body = await req.json().catch(() => ({}))
  const parsed = bulkSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const uniqueIds = Array.from(new Set(parsed.data.ids.map((id) => id.trim()).filter((id) => id.length > 0)))
  if (uniqueIds.length === 0) {
    return NextResponse.json({ error: "ids is required" }, { status: 400 })
  }

  const { action, stageId } = parsed.data
  const workspaceId = auth.workspace.id
  const requiredAction = action === "delete" ? "delete" : "edit"
  const allowed = await hasResourceActionForAuth(auth, "deals", requiredAction)
  if (!allowed) {
    return NextResponse.json({ error: `Missing permission: deals:${requiredAction}` }, { status: 403 })
  }

  const deals = (await dealManagementService.resolveBulkAccessRows(workspaceId, uniqueIds)) as BulkDealRow[]

  if (deals.length !== uniqueIds.length) {
    return NextResponse.json({ error: "One or more deals not found" }, { status: 404 })
  }

  const hasAllPermission = await hasPermissionForAuth(
    auth,
    action === "delete" ? "deals:delete_all" : "deals:edit_all"
  )
  if (!hasAllPermission) {
    const hasForeignDeal = deals.some((deal: BulkDealRow) => deal.ownerId !== auth.user.id)
    if (hasForeignDeal) {
      return NextResponse.json({ error: "Forbidden: No access to one or more deals" }, { status: 403 })
    }
  }

  const scopedDealIds = deals.map((deal: BulkDealRow) => deal.id)

  if (action === "delete") {
    const result = await dealManagementService.bulkDelete(workspaceId, scopedDealIds, auth.user.id)
    return NextResponse.json({ success: true, count: result.count })
  }

  if (action === "move") {
    if (!stageId) {
      return NextResponse.json({ error: "stageId is required for move action" }, { status: 400 })
    }

    try {
      const result = await dealManagementService.bulkMove(auth, scopedDealIds, stageId)
      return NextResponse.json({ success: true, count: result.count })
    } catch (error) {
      const message = error instanceof Error ? error.message : "Invalid stage"
      return NextResponse.json({ error: message }, { status: 400 })
    }
  }

  return NextResponse.json({ error: "Invalid action" }, { status: 400 })
})
