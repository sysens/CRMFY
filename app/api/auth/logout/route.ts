import { NextRequest, NextResponse } from "next/server"

import { clearSessionCookie, clearRefreshCookie, deleteSession, getSessionId, getAuth } from "@/lib/server/auth"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { clearCsrfToken } from "@/lib/server/csrf"

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  const sessionId = getSessionId(req)
  
  if (sessionId) {
    await deleteSession(sessionId)
  }

  if (auth) {
    await createAuditLog({
      action: AuditAction.LOGOUT,
      entityType: "auth",
      entityId: auth.user.id,
      userId: auth.user.id,
      workspaceId: auth.workspace?.id || "",
    })
  }

  await clearCsrfToken()

  const res = NextResponse.json({ ok: true })
  clearSessionCookie(res)
  clearRefreshCookie(res)
  return res
}
