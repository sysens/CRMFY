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

const reorderSchema = z.object({
  leadId: z.string().trim().min(1),
  /** Yangi yuqori qo'shni; null — ustun boshi */
  afterLeadId: z.string().trim().min(1).nullable(),
  pipelineId: z.string().trim().min(1).optional().nullable(),
})

/**
 * POST /api/leads/reorder — lidning ustun ichidagi joyini saqlaydi.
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

  if (parsed.data.pipelineId) {
    const pipelineScope = await ensurePipelineScope(auth, auth.workspace.id, parsed.data.pipelineId)
    if (pipelineScope.failure) {
      return NextResponse.json({ error: pipelineScope.failure.error }, { status: pipelineScope.failure.status })
    }
  }

  try {
    const { leadId, afterLeadId, pipelineId } = parsed.data
    await leadManagementService.moveLeadWithinColumn(auth, leadId, { afterLeadId, pipelineId })
    return NextResponse.json({ success: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : ""
    if (message === "Lead not found") {
      return NextResponse.json({ error: "Lid topilmadi" }, { status: 404 })
    }
    if (message === LEAD_REORDER_FORBIDDEN_ERROR) {
      return NextResponse.json({ error: message }, { status: 403 })
    }
    throw error
  }
})
