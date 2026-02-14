/**
 * Leads Kanban API Route
 * 
 * GET - Get leads kanban board data with statuses and leads
 */

import { NextRequest } from "next/server"
import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { leadService } from "@/lib/server/services"
import { forbidden, jsonSuccess } from "@/lib/server/responses"
import { isAgent } from "@/lib/server/tenant"

export const dynamic = "force-dynamic"

export const GET = withAuth(async (_req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "leads", "view"))) {
    return forbidden("Missing permission: leads:view")
  }

  const kanbanData = await leadService.getKanbanData(
    auth.workspace.id,
    isAgent(auth) ? auth.user.id : undefined
  )
  return jsonSuccess(kanbanData)
})
