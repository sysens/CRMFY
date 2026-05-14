/**
 * Leads Kanban API Route
 * 
 * GET - Get leads kanban board data with statuses and leads
 *       Supports ?mine=true to force owner-only view
 */

import { NextRequest } from "next/server"
import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { ADMIN_ONLY_LEAD_STAGE_IDS, normalizeLeadStageId } from "@/lib/server/lead-stages"
import { leadService } from "@/lib/server/services"
import { forbidden, jsonSuccess } from "@/lib/server/responses"

export const dynamic = "force-dynamic"

function isAdminOnlyLeadStage(stageId: string): boolean {
  return ADMIN_ONLY_LEAD_STAGE_IDS.has(normalizeLeadStageId(stageId) ?? stageId)
}

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "leads", "view"))) {
    return forbidden("Missing permission: leads:view")
  }

  const url = new URL(req.url)
  const forceMine = url.searchParams.get("mine") === "true"
  const pipelineId = url.searchParams.get("pipelineId") || undefined
  const isAdmin = auth.membership?.role === "admin"
  const canViewAllLeads = isAdmin || (await hasPermissionForAuth(auth, "leads:view_all"))

  // If user explicitly wants "mine" or doesn't have view_all permission, filter by owner
  const ownerId = (forceMine || !canViewAllLeads) ? auth.user.id : undefined

  const kanbanData = await leadService.getKanbanData(
    auth.workspace.id,
    ownerId,
    pipelineId,
  )

  if (!canViewAllLeads) {
    return jsonSuccess({
      ...kanbanData,
      statuses: kanbanData.statuses.filter((stage) => !isAdminOnlyLeadStage(stage.id)),
      leads: kanbanData.leads.filter((lead) => !isAdminOnlyLeadStage(lead.status)),
    })
  }

  return jsonSuccess(kanbanData)
})
