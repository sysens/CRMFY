import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { automationTestRunService } from "@/lib/server/services/automation-test-run"

interface RouteParams {
  params: Promise<{ id: string }>
}

export async function GET(req: NextRequest, { params }: RouteParams) {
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

  const { id } = await params
  const run = await automationTestRunService.getById(auth.workspace.id, id)
  if (!run) {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }

  return NextResponse.json(run)
}
