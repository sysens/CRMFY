import { prisma } from "@/lib/server/db"
import { Prisma } from "@prisma/client"
import type { AutomationRuleCreateInput, AutomationRuleListFilters, AutomationRuleUpdateInput } from "./automation-rule.types"

const automationRuleInclude = {
  actions: { orderBy: { order: "asc" as const } },
  pipeline: { select: { id: true, name: true } },
  stage: { select: { id: true, name: true } },
}

function nullableJsonInput(value: AutomationRuleCreateInput["conditionJson"] | undefined) {
  if (value === undefined) return undefined
  return value === null ? Prisma.JsonNull : value
}

export function listAutomationRules(filters: AutomationRuleListFilters) {
  return prisma.automationRule.findMany({
    where: {
      workspaceId: filters.workspaceId,
      ...(filters.pipelineId ? { pipelineId: filters.pipelineId } : {}),
      ...(filters.stageId ? { stageId: filters.stageId } : {}),
      ...(filters.kind ? { kind: filters.kind } : {}),
      ...(filters.enabled !== undefined ? { enabled: filters.enabled } : {}),
    },
    include: automationRuleInclude,
    orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
  })
}

export function findAutomationRuleById(workspaceId: string, id: string) {
  return prisma.automationRule.findFirst({
    where: { id, workspaceId },
    include: automationRuleInclude,
  })
}

export function createAutomationRule(input: AutomationRuleCreateInput) {
  return prisma.automationRule.create({
    data: {
      workspaceId: input.workspaceId,
      pipelineId: input.pipelineId ?? null,
      stageId: input.stageId ?? null,
      name: input.name ?? null,
      kind: input.kind ?? "rule",
      groupKey: input.groupKey ?? null,
      sortOrder: input.sortOrder ?? 0,
      triggerType: input.triggerType,
      triggerConfigJson: input.triggerConfigJson,
      conditionJson: nullableJsonInput(input.conditionJson),
      runTimingJson: nullableJsonInput(input.runTimingJson),
      enabled: input.enabled ?? true,
      actions: {
        create: input.actions.map((action, index) => ({
          type: action.type,
          configJson: action.configJson,
          order: action.order ?? index,
        })),
      },
    },
    include: automationRuleInclude,
  })
}

export async function updateAutomationRule(
  workspaceId: string,
  id: string,
  input: AutomationRuleUpdateInput
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.automationRule.findFirst({
      where: { id, workspaceId },
      select: { id: true },
    })

    if (!existing) {
      return null
    }

    const updateData: Prisma.AutomationRuleUncheckedUpdateManyInput = {
      ...(input.pipelineId !== undefined ? { pipelineId: input.pipelineId } : {}),
      ...(input.stageId !== undefined ? { stageId: input.stageId } : {}),
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.kind !== undefined ? { kind: input.kind } : {}),
      ...(input.groupKey !== undefined ? { groupKey: input.groupKey } : {}),
      ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
      ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
      ...(input.triggerType !== undefined ? { triggerType: input.triggerType } : {}),
      ...(input.triggerConfigJson !== undefined ? { triggerConfigJson: input.triggerConfigJson } : {}),
      ...(input.conditionJson !== undefined ? { conditionJson: nullableJsonInput(input.conditionJson) } : {}),
      ...(input.runTimingJson !== undefined ? { runTimingJson: nullableJsonInput(input.runTimingJson) } : {}),
    }

    await tx.automationRule.updateMany({
      where: { id, workspaceId },
      data: updateData,
    })

    if (input.actions) {
      await tx.automationAction.deleteMany({
        where: {
          workspaceId,
          ruleId: id,
        },
      })

      if (input.actions.length > 0) {
        await tx.automationAction.createMany({
          data: input.actions.map((action, index) => ({
            workspaceId,
            ruleId: id,
            type: action.type,
            configJson: action.configJson,
            order: action.order ?? index,
          })),
        })
      }
    }

    return tx.automationRule.findFirst({
      where: { id, workspaceId },
      include: automationRuleInclude,
    })
  })
}

export async function deleteAutomationRule(workspaceId: string, id: string): Promise<boolean> {
  const deleted = await prisma.automationRule.deleteMany({
    where: { id, workspaceId },
  })

  return deleted.count > 0
}
