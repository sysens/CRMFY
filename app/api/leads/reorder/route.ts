import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { ensurePipelineScope } from "@/lib/server/pipeline-scope"
import {
  LEAD_REORDER_FORBIDDEN_ERROR,
  leadManagementService,
} from "@/lib/server/services/lead-management.service"

export const dynamic = "force-dynamic"

const MAX_REORDER_ITEMS = 500

const reorderSchema = z.object({
  status: z.string().trim().min(1).max(128),
  orderedIds: z.array(z.string().trim().min(1)).min(1).max(MAX_REORDER_ITEMS),
  pipelineId: z.string().trim().min(1).optional().nullable(),
})

/**
 * POST /api/leads/reorder — ustun ichidagi tartibni bitta tranzaksiyada saqlaydi.
 * Faqat `boardOrder` o'zgaradi; egasi/orgUnit hech qachon o'zgarmaydi ("claim" yo'q).
 */
export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "leads", "edit"))) {
    return NextResponse.json({ error: "Missing permission: leads:edit" }, { status: 403 })
  }

  const parsed = reorderSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const orderedIds = Array.from(new Set(parsed.data.orderedIds))
  if (orderedIds.length !== parsed.data.orderedIds.length) {
    return NextResponse.json({ error: "orderedIds takrorlanmasligi kerak" }, { status: 400 })
  }

  if (parsed.data.pipelineId) {
    const pipelineScope = await ensurePipelineScope(auth, auth.workspace.id, parsed.data.pipelineId)
    if (pipelineScope.failure) {
      return NextResponse.json({ error: pipelineScope.failure.error }, { status: pipelineScope.failure.status })
    }
  }

  try {
    const result = await leadManagementService.reorderLeads(auth, parsed.data.status, orderedIds)
    return NextResponse.json({ success: true, count: result.count })
  } catch (error) {
    const message = error instanceof Error ? error.message : ""
    if (message === "Lead not found" || message === "lead_reorder_mismatch") {
      return NextResponse.json({ error: "Lidlardan biri topilmadi" }, { status: 404 })
    }
    if (message === LEAD_REORDER_FORBIDDEN_ERROR) {
      return NextResponse.json({ error: message }, { status: 403 })
    }
    throw error
  }
})
