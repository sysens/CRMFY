import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { getAuth } from "@/lib/server/auth"
import { canAccessEntity, hasResourceActionForAuth } from "@/lib/server/permissions"
import { validateCsrfToken } from "@/lib/server/csrf"
import { dealService } from "@/lib/server/services/deal/deal.service"
import { serializeDeal } from "@/lib/server/services/deal/deal.serializer"
import { ensureStageScope } from "@/lib/server/pipeline-scope"

const moveSchema = z.object({
  stageId: z.string().min(1),
  afterDealId: z.string().min(1).nullable().optional(),
})

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "deals", "edit"))) {
    return NextResponse.json({ error: "Missing permission: deals:edit" }, { status: 403 })
  }

  const parsed = moveSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const workspaceId = auth.workspace.id
  const existingDeal = await dealService.findById(id, workspaceId)
  if (!existingDeal) {
    return NextResponse.json({ error: "Deal not found" }, { status: 404 })
  }
  if (!(await canAccessEntity(auth, existingDeal, "deals:edit_all"))) {
    return NextResponse.json({ error: "Forbidden: No edit access" }, { status: 403 })
  }

  try {
    const scopedStage = await ensureStageScope(auth, workspaceId, parsed.data.stageId)
    if (scopedStage.failure) {
      return NextResponse.json({ error: scopedStage.failure.error }, { status: scopedStage.failure.status })
    }

    const updatedDeal = await dealService.moveStage(
      id,
      workspaceId,
      scopedStage.value.id,
      auth.user.id,
      parsed.data.afterDealId
    )
    const result = await serializeDeal(workspaceId, updatedDeal.id)
    return NextResponse.json({ deal: result })
  } catch (error) {
    if (error instanceof Error && error.message === "Deal not found") {
        return NextResponse.json({ error: "Deal not found" }, { status: 404 })
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : "Failed to move stage" }, { status: 400 })
  }
}
