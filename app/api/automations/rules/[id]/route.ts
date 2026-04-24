import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { actionConfigSchemas, triggerConfigSchemas } from "@/lib/server/automations"
import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import type { JsonObject } from "@/lib/shared/json"
import { automationRuleService } from "@/lib/server/services/automation-rule"
import type { ActionType, TriggerType } from "@/lib/types/automation"

interface RouteParams {
  params: Promise<{ id: string }>
}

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

const triggerUpdateSchema = z.union([
  z.object({ triggerType: z.literal("stage_entry" satisfies TriggerType), triggerConfigJson: triggerConfigSchemas.stage_entry }),
  z.object({ triggerType: z.literal("lead_created" satisfies TriggerType), triggerConfigJson: triggerConfigSchemas.lead_created }),
  z.object({ triggerType: z.literal("message_received" satisfies TriggerType), triggerConfigJson: triggerConfigSchemas.message_received }),
  z.object({ triggerType: z.literal("time_based" satisfies TriggerType), triggerConfigJson: triggerConfigSchemas.time_based }),
  z.object({ triggerType: z.undefined(), triggerConfigJson: z.undefined() }),
])

const updateSchema = z.intersection(
  z.object({
    pipelineId: z.string().min(1).nullable().optional(),
    stageId: z.string().min(1).nullable().optional(),
    enabled: z.boolean().optional(),
    actions: z.array(actionSchema).optional(),
  }),
  triggerUpdateSchema,
)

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
  const parsed = updateSchema.safeParse(await req.json().catch(() => null))

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const existing = await automationRuleService.getById(auth.workspace.id, id)

  if (!existing) {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }

  const { actions, triggerType, triggerConfigJson, pipelineId, stageId, enabled } = parsed.data
  try {
    const rule = await automationRuleService.update(auth, auth.workspace.id, id, {
      pipelineId,
      stageId,
      enabled,
      triggerType,
      triggerConfigJson: triggerConfigJson as JsonObject | undefined,
      actions: actions?.map((action) => ({
        type: action.type,
        configJson: action.configJson as JsonObject,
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
