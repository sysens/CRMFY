import { NextRequest, NextResponse } from "next/server"

import { clearSessionCookie, clearRefreshCookie, deleteSession, getSessionId, getAuth } from "@/lib/server/auth"
import { extractRequestContext } from "@/lib/server/auth/request-context"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { clearCsrfToken, validateCsrfToken } from "@/lib/server/csrf"
import { logger } from "@/lib/server/logger"

async function reportLogoutActivity(input: {
  userId: string
  workspaceId: string | null
  sessionId: string | undefined
  ipAddress: string
}): Promise<void> {
  const { notifyAuthActivity } = await import("@/lib/server/monitoring/activity-alerts")
  await notifyAuthActivity({
    event: "logout",
    userId: input.userId,
    workspaceId: input.workspaceId,
    sessionId: input.sessionId,
    ipAddress: input.ipAddress,
  })
}

export async function POST(req: NextRequest) {
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const auth = await getAuth(req)
  const sessionId = getSessionId(req)
  const requestContext = extractRequestContext(req)

  if (sessionId) {
    try {
      await deleteSession(sessionId)
    } catch {
      // Continue despite session deletion error
    }
  }

  if (auth) {
    try {
      await createAuditLog({
        action: AuditAction.LOGOUT,
        entityType: "auth",
        entityId: auth.user.id,
        userId: auth.user.id,
        workspaceId: auth.workspace?.id || "",
      })
    } catch {
      // Continue despite audit log error
    }
  }

  try {
    await clearCsrfToken()
  } catch {
    // Continue despite CSRF clearing error
  }

  const res = NextResponse.json({ ok: true })
  clearSessionCookie(res, req)
  clearRefreshCookie(res, req)

  if (auth) {
    void reportLogoutActivity({
      userId: auth.user.id,
      workspaceId: auth.workspace?.id ?? null,
      sessionId,
      ipAddress: requestContext.ipAddress,
    }).catch((error: unknown) => {
      logger.warn({ err: error, userId: auth.user.id }, "[monitoring-bot] failed to report logout activity")
    })
  }

  return res
}
