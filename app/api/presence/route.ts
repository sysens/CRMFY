/**
 * Employee Presence API
 * 
 * GET – Get current user's presence status
 * POST – Update presence (clock in/out, status change)
 */

import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { invalidateByTag } from "@/lib/server/cache"
import { jsonSuccess, badRequest } from "@/lib/server/responses"
import { presenceService } from "@/lib/server/services/presence"
import type { PresenceCurrentState } from "@/lib/server/services/presence/presence.types"

export const dynamic = "force-dynamic"

const presenceUpdateSchema = z.object({
  action: z.enum(["CLOCK_IN", "CLOCK_OUT", "GO_AVAILABLE", "GO_AWAY"]),
})

async function buildPresencePayload(auth: AuthenticatedContext, presence: PresenceCurrentState) {
  const history = await presenceService.getHistory({
    workspaceId: auth.workspace.id,
    userId: auth.user.id,
    limit: 20,
  })
  const dailyStat = history.dailyStats[0] ?? null

  return {
    status: presence.status,
    clockedInAt: presence.clockedInAt,
    clockedOutAt: presence.clockedOutAt,
    totalMinutesToday: presence.totalMinutesToday,
    onlineMinutesToday: dailyStat?.onlineMinutes ?? 0,
    awayMinutesToday: dailyStat?.awayMinutes ?? 0,
  }
}

export const GET = withAuth(async (_req: NextRequest, auth: AuthenticatedContext) => {
  const presence = await presenceService.getCurrentState(auth.workspace.id, auth.user.id)

  return jsonSuccess(await buildPresencePayload(auth, presence))
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const body = presenceUpdateSchema.safeParse(await req.json().catch(() => null))
  if (!body.success) {
    return badRequest("Invalid body", body.error.flatten())
  }

  const presence = await presenceService.update({
    workspaceId: auth.workspace.id,
    userId: auth.user.id,
    action: body.data.action,
    ipAddress: req.headers.get("x-forwarded-for") || req.headers.get("x-real-ip") || null,
    userAgent: req.headers.get("user-agent") || null,
  })

  await invalidateByTag(`workspace:${auth.workspace.id}`)

  return jsonSuccess(await buildPresencePayload(auth, presence))
})
