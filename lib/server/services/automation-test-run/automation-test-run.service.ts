import { validateActionConfig } from "@/lib/server/automations"
import { automationRuleService } from "@/lib/server/services/automation-rule"
import type { JsonObject, JsonValue } from "@/lib/shared/json"
import type { ActionType } from "@/lib/types/automation"
import type { JsonValue as PrismaJsonValue } from "@prisma/client/runtime/library"
import * as repository from "./automation-test-run.repository"
import type { AutomationDryRunInput, AutomationRunListFilters } from "./automation-test-run.types"

const TRIGGER_STAGE_MOVE_ACTION = "trigger_stage_move"

function toJsonObject(value: Record<string, string | number | boolean | null>): JsonObject {
  return value
}

function toSharedJsonValue(value: PrismaJsonValue): JsonValue {
  if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value
  }
  if (Array.isArray(value)) {
    return value.map((item) => toSharedJsonValue(item))
  }

  const converted: JsonObject = {}
  for (const [key, nested] of Object.entries(value)) {
    converted[key] = nested === undefined ? null : toSharedJsonValue(nested)
  }
  return converted
}

function summarizeAction(actionType: string): string {
  switch (actionType) {
    case "create_task":
      return "Vazifa yaratilardi"
    case "assign_user":
      return "Mas’ul xodim o‘zgartirilardi"
    case "assign_round_robin_online":
      return "Online xodimlardan biri round-robin orqali tanlanardi"
    case "change_field":
      return "Bitim maydoni o‘zgartirilardi"
    case "send_sms":
      return "SMS yuborilardi"
    case "send_email":
      return "Email yuborilardi"
    case "send_notification":
      return "Xodimga notification yuborilardi"
    case "send_message":
      return "Chat kanaliga xabar navbatga qo‘yilardi"
    case "send_webhook":
      return "Webhook navbatga qo‘yilardi"
    case "wait_delay":
      return "Robot keyingi actionlarni kechiktirib davom ettirardi"
    case "add_timeline_comment":
      return "Timeline izohi qo‘shilardi"
    default:
      return "Action bajarilardi"
  }
}

export class AutomationTestRunService {
  list(filters: AutomationRunListFilters) {
    return repository.listAutomationRuns(filters)
  }

  getById(workspaceId: string, id: string) {
    return repository.findAutomationRunById(workspaceId, id)
  }

  async createDryRun(input: AutomationDryRunInput) {
    const rule = await automationRuleService.getById(input.workspaceId, input.ruleId)
    if (!rule) {
      throw new Error("Automation rule not found")
    }

    if (rule.kind === "trigger") {
      const step = {
        ruleId: rule.id,
        actionId: null,
        actionType: TRIGGER_STAGE_MOVE_ACTION,
        status: "completed",
        order: 0,
        inputJson: {
          triggerType: rule.triggerType,
          stageId: rule.stageId ?? null,
        },
        outputJson: toJsonObject({
          dryRun: true,
          summary: "Trigger CRM item’ni shu bosqichga o‘tkazardi",
        }),
      }

      return repository.createAutomationDryRun(input, [step], "completed", {
        dryRun: true,
        steps: 1,
        externalDeliverySkipped: true,
      })
    }

    const steps = rule.actions.map((action, index) => {
      const configJson = toSharedJsonValue(action.configJson)
      const parsed = validateActionConfig(action.type as ActionType, configJson)
      const status = parsed.success ? "completed" : "invalid"
      return {
        ruleId: rule.id,
        actionId: action.id,
        actionType: action.type,
        status,
        order: action.order ?? index,
        inputJson: {
          configJson,
        },
        outputJson: {
          dryRun: true,
          externalDeliverySkipped: ["send_sms", "send_email", "send_webhook", "send_message"].includes(action.type),
          summary: summarizeAction(action.type),
        },
        error: parsed.success ? null : parsed.error.message,
      }
    })

    const hasInvalidStep = steps.some((step) => step.status === "invalid")

    return repository.createAutomationDryRun(
      input,
      steps,
      hasInvalidStep ? "failed" : "completed",
      {
        dryRun: true,
        steps: steps.length,
        externalDeliverySkipped: true,
      },
      hasInvalidStep ? "One or more actions have invalid configuration" : null
    )
  }
}

export const automationTestRunService = new AutomationTestRunService()
