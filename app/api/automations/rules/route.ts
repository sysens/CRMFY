import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { actionConfigSchemas, triggerConfigSchemas } from "@/lib/server/automations"
import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { recordAuditLog } from "@/lib/server/audit-logger"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import type { JsonObject } from "@/lib/shared/json"
import { automationRuleService } from "@/lib/server/services/automation-rule"
import type { ActionType, TriggerType } from "@/lib/types/automation"

const triggerCreateSchema = z.discriminatedUnion("triggerType", [
  z.object({ triggerType: z.literal("stage_entry" satisfies TriggerType), triggerConfigJson: triggerConfigSchemas.stage_entry }),
  z.object({ triggerType: z.literal("lead_created" satisfies TriggerType), triggerConfigJson: triggerConfigSchemas.lead_created }),
  z.object({ triggerType: z.literal("message_received" satisfies TriggerType), triggerConfigJson: triggerConfigSchemas.message_received }),
  z.object({ triggerType: z.literal("time_based" satisfies TriggerType), triggerConfigJson: triggerConfigSchemas.time_based }),
])

const actionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("create_task" satisfies ActionType), configJson: actionConfigSchemas.create_task, order: z.number().int().nonnegative().optional() }),
  z.object({ type: z.literal("add_tag" satisfies ActionType), configJson: actionConfigSchemas.add_tag, order: z.number().int().nonnegative().optional() }),
  z.object({ type: z.literal("remove_tag" satisfies ActionType), configJson: actionConfigSchemas.remove_tag, order: z.number().int().nonnegative().optional() }),
  z.object({ type: z.literal("assign_user" satisfies ActionType), configJson: actionConfigSchemas.assign_user, order: z.number().int().nonnegative().optional() }),
  z.object({ type: z.literal("change_field" satisfies ActionType), configJson: actionConfigSchemas.change_field, order: z.number().int().nonnegative().optional() }),
  z.object({ type: z.literal("complete_task" satisfies ActionType), configJson: actionConfigSchemas.complete_task, order: z.number().int().nonnegative().optional() }),
  z.object({ type: z.literal("send_email" satisfies ActionType), configJson: actionConfigSchemas.send_email, order: z.number().int().nonnegative().optional() }),
  z.object({ type: z.literal("send_webhook" satisfies ActionType), configJson: actionConfigSchemas.send_webhook, order: z.number().int().nonnegative().optional() }),
  z.object({ type: z.literal("send_sms" satisfies ActionType), configJson: actionConfigSchemas.send_sms, order: z.number().int().nonnegative().optional() }),
  z.object({ type: z.literal("send_notification" satisfies ActionType), configJson: actionConfigSchemas.send_notification, order: z.number().int().nonnegative().optional() }),
  z.object({ type: z.literal("wait_delay" satisfies ActionType), configJson: actionConfigSchemas.wait_delay, order: z.number().int().nonnegative().optional() }),
])

const createSchema = z.intersection(
  z.object({
    pipelineId: z.string().min(1).optional(),
    stageId: z.string().min(1).optional(),
    enabled: z.boolean().optional(),
    actions: z.array(actionSchema).default([]),
  }),
  triggerCreateSchema,
)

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
  const enabled = searchParams.get("enabled")

  const rules = await automationRuleService.list({
    workspaceId: auth.workspace.id,
    ...(pipelineId ? { pipelineId } : {}),
    ...(stageId ? { stageId } : {}),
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

  const parsed = createSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const { pipelineId, stageId, triggerType, triggerConfigJson, enabled = true, actions } = parsed.data

  try {
    const rule = await automationRuleService.create(auth, {
      workspaceId: auth.workspace.id,
      pipelineId: pipelineId ?? null,
      stageId: stageId ?? null,
      triggerType,
      triggerConfigJson: triggerConfigJson as JsonObject,
      enabled,
      actions: actions.map((action) => ({
        type: action.type,
        configJson: action.configJson as JsonObject,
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
