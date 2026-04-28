import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { recordAuditLog } from "@/lib/server/audit-logger"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { automationRuleService } from "@/lib/server/services/automation-rule"
import { createAutomationRulePayloadSchema } from "@/lib/server/services/automation-rule/automation-rule.schemas"

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "automations", "view"))) {
    return NextResponse.json({ error: "Missing permission: automations:view" }, { status: 403 })
  }

  const { searchParams } = new URL(req.url)
  const pipelineId = searchParams.get("pipelineId")
  const stageId = searchParams.get("stageId")
  const kind = searchParams.get("kind")
  const enabled = searchParams.get("enabled")

  const rules = await automationRuleService.list({
    workspaceId: auth.workspace.id,
    ...(pipelineId ? { pipelineId } : {}),
    ...(stageId ? { stageId } : {}),
    ...(kind === "rule" || kind === "trigger" ? { kind } : {}),
    ...(enabled !== null ? { enabled: enabled === "true" } : {}),
  })

  return NextResponse.json(rules)
}

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "automations", "create"))) {
    return NextResponse.json({ error: "Missing permission: automations:create" }, { status: 403 })
  }

  const parsed = createAutomationRulePayloadSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const {
    actions,
    conditionJson,
    enabled = true,
    groupKey,
    kind,
    name,
    pipelineId,
    runTimingJson,
    sortOrder,
    stageId,
    triggerConfigJson,
    triggerType,
  } = parsed.data

  try {
    const rule = await automationRuleService.create(auth, {
      workspaceId: auth.workspace.id,
      pipelineId: pipelineId ?? null,
      stageId: stageId ?? null,
      name: name ?? null,
      kind: kind ?? "rule",
      groupKey: groupKey ?? null,
      sortOrder: sortOrder ?? 0,
      triggerType,
      triggerConfigJson,
      conditionJson: conditionJson ?? null,
      runTimingJson: runTimingJson ?? null,
      enabled,
      actions: actions.map((action) => ({
        type: action.type,
        configJson: action.configJson,
        order: action.order,
      })),
    })

    await recordAuditLog({
      workspaceId: auth.workspace.id,
      userId: auth.user.id,
      action: "automation.create",
      entityType: "automation_rule",
      entityId: rule.id,
      payload: { triggerType, triggerConfigJson, actions: actions.length },
      req,
    })

    return NextResponse.json(rule, { status: 201 })
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to create automation rule" },
      { status: 400 }
    )
  }
}
