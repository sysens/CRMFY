import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { recordAuditLog } from "@/lib/server/audit-logger"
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

    await recordAuditLog({
      workspaceId: auth.workspace.id,
      userId: auth.user.id,
      action: "automation.update",
      entityType: "automation_rule",
      entityId: id,
      payload: {
        changedFields: Object.keys(parsed.data),
        triggerType: triggerType ?? existing.triggerType,
        enabled: enabled ?? existing.enabled,
        ...(actions ? { actions: actions.length, actionTypes: actions.map((action) => action.type) } : {}),
      },
      oldData: {
        name: existing.name,
        enabled: existing.enabled,
        triggerType: existing.triggerType,
        triggerConfigJson: existing.triggerConfigJson,
        pipelineId: existing.pipelineId,
        stageId: existing.stageId,
      },
      newData: {
        name: rule?.name ?? existing.name,
        enabled: rule?.enabled ?? existing.enabled,
        triggerType: rule?.triggerType ?? existing.triggerType,
        triggerConfigJson: rule?.triggerConfigJson ?? existing.triggerConfigJson,
        pipelineId: rule?.pipelineId ?? existing.pipelineId,
        stageId: rule?.stageId ?? existing.stageId,
      },
      req,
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

  await recordAuditLog({
    workspaceId: auth.workspace.id,
    userId: auth.user.id,
    action: "automation.delete",
    entityType: "automation_rule",
    entityId: id,
    payload: {
      name: existing.name,
      kind: existing.kind,
      triggerType: existing.triggerType,
      triggerConfigJson: existing.triggerConfigJson,
      pipelineId: existing.pipelineId,
      stageId: existing.stageId,
      actionTypes: existing.actions.map((action) => action.type),
    },
    req,
  })

  return NextResponse.json({ success: true })
}
