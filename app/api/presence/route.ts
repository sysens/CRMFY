/**
 * Employee Presence API
 * 
 * GET – Get current user's presence status
 * POST – Update presence (clock in/out, status change)
 */

import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { getIP } from "@/lib/server/rate-limit"
import { jsonSuccess, badRequest } from "@/lib/server/responses"
import { presenceService } from "@/lib/server/services/presence"
import type { PresenceCurrentState } from "@/lib/server/services/presence/presence.types"

export const dynamic = "force-dynamic"

const presenceUpdateSchema = z.object({
  action: z.enum(["CLOCK_IN", "CLOCK_OUT", "GO_AVAILABLE", "GO_AWAY"]),
})

function resolveClientIp(req: NextRequest): string | null {
  const ip = getIP(req)
  return ip && ip !== "unknown" && ip !== "local-dev" ? ip : null
}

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
    // Xom X-Forwarded-For/X-Real-IP mijoz tomonidan soxtalashtirilishi mumkin — ishonchli proxy
    // zanjiridan (TRUSTED_PROXY_HOPS) aniqlangan IP saqlanadi
    ipAddress: resolveClientIp(req),
    userAgent: req.headers.get("user-agent") || null,
  })

  // Dashboard statistikasi keshini bekor qilmaymiz: xodimlar heatmap'i alohida
  // /api/dashboard/presence-heatmap endpointida qisqa TTL bilan keshlanadi.

  return jsonSuccess(await buildPresencePayload(auth, presence))
})
