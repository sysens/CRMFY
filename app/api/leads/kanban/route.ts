/**
 * Leads Kanban API Route
 *
 * GET - lid kanbani (har bir ustun alohida sahifalanadi)
 *   ?pipelineId=&limit=   — barcha ustunlar, har biridan `limit` ta (default 50, max 100)
 *   &status=&cursor=      — faqat shu ustunning keyingi sahifasi
 *   &leadId=              — bitta karta (realtime yangilash uchun)
 *   &q=&leadSourceId=     — qidiruv va manba filtri (yuqoridagi uchala rejimda ham qo'llanadi)
 *   ?mine=true            — faqat o'zimniki
 */

import { NextRequest, NextResponse } from "next/server"
import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { ADMIN_ONLY_LEAD_STAGE_IDS, normalizeLeadStageId } from "@/lib/server/lead-stages"
import { ensurePipelineScope } from "@/lib/server/pipeline-scope"
import { leadService } from "@/lib/server/services"
import { badRequest, forbidden, jsonSuccess } from "@/lib/server/responses"

export const dynamic = "force-dynamic"

const MAX_SEARCH_LENGTH = 100

function isAdminOnlyLeadStage(stageId: string): boolean {
  return ADMIN_ONLY_LEAD_STAGE_IDS.has(normalizeLeadStageId(stageId) ?? stageId)
}

function optionalParam(url: URL, key: string): string | undefined {
  const value = url.searchParams.get(key)?.trim()
  return value ? value : undefined
}

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "leads", "view"))) {
    return forbidden("Missing permission: leads:view")
  }

  const url = new URL(req.url)
  const forceMine = url.searchParams.get("mine") === "true"
  const pipelineId = optionalParam(url, "pipelineId")
  const status = optionalParam(url, "status")
  const cursor = optionalParam(url, "cursor")
  const leadId = optionalParam(url, "leadId")
  const limitRaw = Number(url.searchParams.get("limit") ?? "")
  const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.trunc(limitRaw) : undefined

  if (cursor && !status) {
    return badRequest("cursor faqat status bilan birga ishlatiladi")
  }

  const isAdmin = auth.membership?.role === "admin"
  const canViewAllLeads = isAdmin || (await hasPermissionForAuth(auth, "leads:view_all"))

  // If user explicitly wants "mine" or doesn't have view_all permission, filter by owner
  const ownerId = (forceMine || !canViewAllLeads) ? auth.user.id : undefined

  if (!canViewAllLeads && status && isAdminOnlyLeadStage(status)) {
    return forbidden("No access to this lead stage")
  }

  // Javobda voronka bosqichlari ham bor — /api/leads/stages bilan bir xil doira tekshiruvi
  if (pipelineId) {
    const pipelineScope = await ensurePipelineScope(auth, auth.workspace.id, pipelineId)
    if (pipelineScope.failure) {
      return NextResponse.json({ error: pipelineScope.failure.error }, { status: pipelineScope.failure.status })
    }
  }

  const kanbanData = await leadService.getKanbanData(auth.workspace.id, ownerId, pipelineId, {
    limit,
    status,
    cursor,
    leadId,
    // Belgilar olib tashlanmaydi: "Telegram: Ali" kabi sarlavhalar aynan ko'ringanidek topilishi kerak
    q: optionalParam(url, "q")?.slice(0, MAX_SEARCH_LENGTH),
    leadSourceId: optionalParam(url, "leadSourceId"),
  })

  if (!canViewAllLeads) {
    return jsonSuccess({
      ...kanbanData,
      statuses: kanbanData.statuses.filter((stage) => !isAdminOnlyLeadStage(stage.id)),
      leads: kanbanData.leads.filter((lead) => !isAdminOnlyLeadStage(lead.status)),
    })
  }

  return jsonSuccess(kanbanData)
})
