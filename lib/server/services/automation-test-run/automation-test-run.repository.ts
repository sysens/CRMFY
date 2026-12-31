import type { Provider } from "@prisma/client"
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

/** Test uchun namuna: so'ralgan bitim yoki robot ustunidagi (voronkasidagi) oxirgi kirgan bitim */
export function findSampleDeal(
  workspaceId: string,
  scope: { id?: string; stageId?: string | null; pipelineId?: string | null }
) {
  return prisma.deal.findFirst({
    where: {
      workspaceId,
      deletedAt: null,
      ...(scope.id ? { id: scope.id } : scope.stageId ? { stageId: scope.stageId } : {}),
      ...(!scope.id && !scope.stageId && scope.pipelineId ? { pipelineId: scope.pipelineId } : {}),
    },
    orderBy: { stageChangedAt: "desc" },
  })
}

export async function hasConnectedChannel(workspaceId: string, providers: Provider[]): Promise<boolean> {
  const account = await prisma.channelAccount.findFirst({
    where: { workspaceId, provider: { in: providers }, status: { not: "disconnected" } },
    select: { id: true },
  })
  return Boolean(account)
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
