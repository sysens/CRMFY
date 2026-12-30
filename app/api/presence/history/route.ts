/**
 * Presence History API – Admin endpoint for viewing employee work time logs
 * 
 * GET – Returns presence logs for all employees (admin) or current user
 */

import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import { jsonSuccess, badRequest } from "@/lib/server/responses"
import { parseAnalyticsDateRange } from "@/lib/server/services/analytics/analytics-range"
import { getWorkspaceTimeZone } from "@/lib/server/services/analytics/workspace-time-zone"
import { presenceService } from "@/lib/server/services/presence"

export const dynamic = "force-dynamic"

const querySchema = z.object({
  userId: z.string().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
})

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (req.headers.get("accept")?.includes("text/html")) {
    const redirectUrl = req.nextUrl.clone()
    redirectUrl.pathname = "/presence/history"
    return NextResponse.redirect(redirectUrl)
  }

  const url = new URL(req.url)
  const parsed = querySchema.safeParse(Object.fromEntries(url.searchParams))
  if (!parsed.success) {
    return badRequest("Invalid query", parsed.error.flatten())
  }

  const { userId, limit } = parsed.data
  // Faqat sana (YYYY-MM-DD) berilsa — workspace vaqti bo'yicha butun kun
  const dates = parseAnalyticsDateRange({
    from: parsed.data.from,
    to: parsed.data.to,
    timeZone: await getWorkspaceTimeZone(auth.workspace.id),
  })
  if (!dates.ok) return badRequest(dates.error)

  const canViewAll = await hasPermissionForAuth(auth, "workspace:manage")

  const effectiveUserId = canViewAll ? userId : auth.user.id
  const result = await presenceService.getHistory({
    workspaceId: auth.workspace.id,
    userId: effectiveUserId ?? null,
    ...dates.range,
    limit,
  })

  return jsonSuccess({ ...result, canViewAll })
})
