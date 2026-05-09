import { NextRequest, NextResponse } from "next/server"

import { withAuth } from "@/lib/server/api-handler"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { validateCsrfToken } from "@/lib/server/csrf"
import { syncConnectedZernioInboxes } from "@/lib/server/zernio-inbox-sync"

export const POST = withAuth(async (req, auth) => {
  if (!(await hasResourceActionForAuth(auth, "inbox", "view"))) {
    return NextResponse.json({ error: "Missing permission: inbox:view" }, { status: 403 })
  }

  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const result = await syncConnectedZernioInboxes({
    workspaceId: auth.workspace.id,
    limitAccounts: 20,
    conversationLimit: 100,
    messageLimit: 100,
  })

  return NextResponse.json({ success: result.errors.length === 0, ...result })
})

export const GET = withAuth(async (_req: NextRequest, auth) => {
  if (!(await hasResourceActionForAuth(auth, "inbox", "view"))) {
    return NextResponse.json({ error: "Missing permission: inbox:view" }, { status: 403 })
  }

  const result = await syncConnectedZernioInboxes({
    workspaceId: auth.workspace.id,
    limitAccounts: 20,
    conversationLimit: 100,
    messageLimit: 100,
  })

  return NextResponse.json({ success: result.errors.length === 0, ...result })
})
