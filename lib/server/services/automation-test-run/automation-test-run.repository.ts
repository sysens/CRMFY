import { prisma } from "@/lib/server/db"
import type { JsonObject } from "@/lib/shared/json"
import type { AutomationDryRunInput, AutomationRunListFilters } from "./automation-test-run.types"

interface DryRunStepInput {
  ruleId: string
  actionId: string | null
  actionType: string
  status: string
  order: number
  inputJson: JsonObject
  outputJson: JsonObject
  error?: string | null
}

export function listAutomationRuns(filters: AutomationRunListFilters) {
  return prisma.automationRun.findMany({
    where: {
      workspaceId: filters.workspaceId,
      ...(filters.ruleId ? { ruleId: filters.ruleId } : {}),
    },
    include: {
      steps: {
        orderBy: { order: "asc" },
      },
    },
    orderBy: { startedAt: "desc" },
    take: filters.limit ?? 25,
  })
}

export function findAutomationRunById(workspaceId: string, id: string) {
  return prisma.automationRun.findFirst({
    where: { id, workspaceId },
    include: {
      steps: {
        orderBy: { order: "asc" },
      },
    },
  })
}

export function createAutomationDryRun(
  input: AutomationDryRunInput,
  steps: DryRunStepInput[],
  status: string,
  resultJson: JsonObject,
  error?: string | null
) {
  const completedAt = new Date()
  return prisma.automationRun.create({
    data: {
      workspaceId: input.workspaceId,
      ruleId: input.ruleId,
      mode: "dry_run",
      status,
      entityType: input.entityType ?? null,
      entityId: input.entityId ?? null,
      inputJson: input.inputJson ?? undefined,
      resultJson,
      completedAt,
      error: error ?? null,
      steps: {
        create: steps.map((step) => ({
          workspaceId: input.workspaceId,
          ruleId: step.ruleId,
          actionId: step.actionId,
          actionType: step.actionType,
          status: step.status,
          order: step.order,
          inputJson: step.inputJson,
          outputJson: step.outputJson,
          error: step.error ?? null,
          completedAt,
        })),
      },
    },
    include: {
      steps: {
        orderBy: { order: "asc" },
      },
    },
  })
}
