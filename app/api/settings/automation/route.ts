import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { AuditAction, recordAuditLog } from "@/lib/server/audit-logger"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { badRequest, forbidden, jsonSuccess } from "@/lib/server/responses"
import {
  getWorkspaceAutomationSettings,
  updateWorkspaceAutomationSettings,
} from "@/lib/server/workspace-automation-settings"

export const dynamic = "force-dynamic"

/**
 * Workspace avtomatlashtirish sozlamalari (opt-in funksiyalar).
 *
 * GET  → { settings: { leadSlaEnabled: boolean | null, leadSlaEffective: boolean } }
 * PATCH { leadSlaEnabled: boolean | null } → xuddi shu shakl.
 *   null = sohaga ko'ra default ("education_consulting" uchun yoqiq, boshqalar uchun o'chiq).
 */
const patchSchema = z.object({
  leadSlaEnabled: z.boolean().nullable(),
})

export const GET = withAuth(async (_req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "settings", "view"))) {
    return forbidden("Missing permission: settings:view")
  }

  const settings = await getWorkspaceAutomationSettings(auth.workspace.id)
  return jsonSuccess({ settings })
})

export const PATCH = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "settings", "edit"))) {
    return forbidden("Missing permission: settings:edit")
  }

  const parsed = patchSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest("Noto'g'ri so'rov", parsed.error.flatten() as Record<string, unknown>)
  }

  const workspaceId = auth.workspace.id
  const previous = await getWorkspaceAutomationSettings(workspaceId)
  const settings = await updateWorkspaceAutomationSettings(workspaceId, {
    leadSlaEnabled: parsed.data.leadSlaEnabled,
  })

  await recordAuditLog({
    workspaceId,
    userId: auth.user.id,
    action: AuditAction.UPDATE,
    entityType: "workspace_automation_settings",
    entityId: workspaceId,
    oldData: { ...previous },
    newData: { ...settings },
    req,
  })

  return jsonSuccess({ settings })
}, { rateLimit: { limit: 30, windowSeconds: 60 } })
