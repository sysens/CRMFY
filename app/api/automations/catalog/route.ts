import { NextRequest, NextResponse } from "next/server"

import { getAutomationCatalogForModules } from "@/lib/server/automations/catalog"
import { getAuth } from "@/lib/server/auth"
import { logger } from "@/lib/server/logger"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { getWorkspaceSettings } from "@/lib/server/workspace-settings"
import { WORKSPACE_MODULE_KEYS } from "@/lib/shared/workspace-modules"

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

  // Sohaga xos (masalan, ta'lim) robotlar faqat tegishli modul yoqilganda ko'rsatiladi.
  // Sozlamalarni o'qib bo'lmasa (vaqtinchalik xato) mavjud funksionallikni yashirmaymiz.
  let enabledModules: readonly string[] = WORKSPACE_MODULE_KEYS
  try {
    enabledModules = (await getWorkspaceSettings(auth.workspace.id)).enabledModules
  } catch (error) {
    logger.warn({ err: error, workspaceId: auth.workspace.id }, "[automations] catalog: workspace settings unavailable")
  }

  return NextResponse.json(getAutomationCatalogForModules(enabledModules))
}
