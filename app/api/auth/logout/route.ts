import { NextRequest, NextResponse } from "next/server"

import { clearSessionCookie, clearRefreshCookie, deleteSession, getSessionId, getAuth } from "@/lib/server/auth"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { clearCsrfToken, validateCsrfToken } from "@/lib/server/csrf"

export async function POST(req: NextRequest) {
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const auth = await getAuth(req)
  const sessionId = getSessionId(req)

  if (sessionId) {
    try {
      await deleteSession(sessionId)
    } catch (error) {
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
    } catch (error) {
      // Continue despite audit log error
    }
  }

  try {
    await clearCsrfToken()
  } catch (error) {
    // Continue despite CSRF clearing error
  }

  const res = NextResponse.json({ ok: true })
  clearSessionCookie(res, req)
  clearRefreshCookie(res, req)
  return res
}
