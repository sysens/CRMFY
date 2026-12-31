import { DEAL_PRIORITY_LABELS, DEAL_STATUS_LABELS } from "@/lib/constants"
import { recordTimelineEvent } from "@/lib/server/events"
import type { JsonValue } from "@/lib/shared/json"
import { TimelineEntityType } from "@/lib/shared/prisma-enums"
import { getWorkflowFieldLabel } from "@/lib/shared/workflow-fields"
import * as repository from "./workflow.repository"
import type { WorkflowEntitySnapshot } from "./workflow.types"

const DEAL_VALUE_LABELS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  status: DEAL_STATUS_LABELS,
  priority: DEAL_PRIORITY_LABELS,
}

/**
 * Workflow bitim yoki lidda qilgan o'zgarishni uning tarixiga yozadi ("Mas'ul: Aziza"); sarlavhasi
 * robotlarniki bilan birga automationTimeline.ts da. Qiymat o'zgarmagan bo'lsa yozilmaydi.
 */
export async function recordWorkflowChange(
  workflowName: string,
  before: WorkflowEntitySnapshot,
  field: string,
  value: JsonValue
): Promise<void> {
  const isOwner = field === "ownerId"
  if ((isOwner ? before.ownerId : before.values[field]) === value) return

  // Ariza, viza va muddatning mas'uli bog'langan bitimda turadi
  const dealId = before.type === "deal" || isOwner ? before.dealId : null
  const isLead = before.type === "lead"
  if (!isLead && !dealId) return

  const text = String(value ?? "")
  const shown = isOwner
    ? await repository.getUserName(text)
    : isLead && field === "status"
      ? await repository.getLeadStageName(before.workspaceId, text)
      : isLead
        ? null
        : DEAL_VALUE_LABELS[field]?.[text]
  await recordTimelineEvent({
    workspaceId: before.workspaceId,
    entityType: isLead ? TimelineEntityType.lead : TimelineEntityType.deal,
    entityId: dealId ?? before.id,
    type: "automation.workflow_changed",
    payload: {
      workflowName,
      change: `${isOwner ? "Mas'ul" : getWorkflowFieldLabel(before.type, field)}: ${shown || text || "bo'sh"}`,
    },
  })
}
