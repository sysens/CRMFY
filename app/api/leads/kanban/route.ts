/**
 * Leads Kanban API Route
 * 
 * GET - Get leads kanban board data with statuses and leads
 */

import { NextRequest } from "next/server"
import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { leadService } from "@/lib/server/services"
import { jsonSuccess } from "@/lib/server/responses"

export const dynamic = "force-dynamic"

export const GET = withAuth(async (_req: NextRequest, auth: AuthenticatedContext) => {
  const kanbanData = await leadService.getKanbanData(auth.workspace.id)
  return jsonSuccess(kanbanData)
})
