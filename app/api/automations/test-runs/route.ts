import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { automationTestRunService } from "@/lib/server/services/automation-test-run"

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!auth.membership) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  if (!(await hasResourceActionForAuth(auth, "automations", "view"))) {
    return NextResponse.json({ error: "Missing permission: automations:view" }, { status: 403 })
  }

  const { searchParams } = new URL(req.url)
  const ruleId = searchParams.get("ruleId")
  const limitParam = searchParams.get("limit")
  const limit = limitParam ? Math.min(Math.max(Number.parseInt(limitParam, 10) || 25, 1), 100) : 25

  const runs = await automationTestRunService.list({
    workspaceId: auth.workspace.id,
    ...(ruleId ? { ruleId } : {}),
    limit,
  })

  return NextResponse.json(runs)
}
