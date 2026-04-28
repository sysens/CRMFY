import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { automationRuleService } from "@/lib/server/services/automation-rule"
import { updateAutomationRulePayloadSchema } from "@/lib/server/services/automation-rule/automation-rule.schemas"

interface RouteParams {
  params: Promise<{ id: string }>
}

export async function GET(req: NextRequest, { params }: RouteParams) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "automations", "view"))) {
    return NextResponse.json({ error: "Missing permission: automations:view" }, { status: 403 })
  }

  const { id } = await params

  const rule = await automationRuleService.getById(auth.workspace.id, id)

  if (!rule) {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }

  return NextResponse.json(rule)
}

export async function PATCH(req: NextRequest, { params }: RouteParams) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "automations", "edit"))) {
    return NextResponse.json({ error: "Missing permission: automations:edit" }, { status: 403 })
  }

  const { id } = await params
  const parsed = updateAutomationRulePayloadSchema.safeParse(await req.json().catch(() => null))

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const existing = await automationRuleService.getById(auth.workspace.id, id)

  if (!existing) {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }

  const {
    actions,
    conditionJson,
    enabled,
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
    const rule = await automationRuleService.update(auth, auth.workspace.id, id, {
      pipelineId,
      stageId,
      name,
      kind,
      groupKey,
      sortOrder,
      enabled,
      triggerType,
      triggerConfigJson,
      conditionJson,
      runTimingJson,
      actions: actions?.map((action) => ({
        type: action.type,
        configJson: action.configJson,
        order: action.order,
      })),
    })

    return NextResponse.json(rule)
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to update automation rule" },
      { status: 400 }
    )
  }
}

export async function DELETE(req: NextRequest, { params }: RouteParams) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "automations", "delete"))) {
    return NextResponse.json({ error: "Missing permission: automations:delete" }, { status: 403 })
  }

  const { id } = await params

  const existing = await automationRuleService.getById(auth.workspace.id, id)

  if (!existing) {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }

  await automationRuleService.delete(auth.workspace.id, id)

  return NextResponse.json({ success: true })
}
