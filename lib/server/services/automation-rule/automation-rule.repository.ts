import { prisma } from "@/lib/server/db"
import { getLeadStageStorageIds, normalizeLeadStageId } from "@/lib/server/lead-stages"
import { Prisma } from "@prisma/client"
import type { AutomationRuleCreateInput, AutomationRuleListFilters, AutomationRuleUpdateInput } from "./automation-rule.types"

const automationRuleInclude = {
  actions: { orderBy: { order: "asc" as const } },
  pipeline: { select: { id: true, name: true } },
  stage: { select: { id: true, name: true } },
}

type AutomationRuleWithRelations = Prisma.AutomationRuleGetPayload<{
  include: typeof automationRuleInclude
}>

function nullableJsonInput(value: AutomationRuleCreateInput["conditionJson"] | undefined) {
  if (value === undefined) return undefined
  return value === null ? Prisma.JsonNull : value
}

function normalizeRuleStageId(rule: AutomationRuleWithRelations): AutomationRuleWithRelations {
  const normalizedStageId = normalizeLeadStageId(rule.stageId)
  if (!normalizedStageId || normalizedStageId === rule.stageId) {
    return rule
  }

  return {
    ...rule,
    stageId: normalizedStageId,
  }
}

export async function listAutomationRules(filters: AutomationRuleListFilters) {
  const stageIds = filters.stageId ? getLeadStageStorageIds(filters.workspaceId, filters.stageId) : []
  const rules = await prisma.automationRule.findMany({
    where: {
      workspaceId: filters.workspaceId,
      // Sozlamalarda yaratilgan eski qoidalarda faqat stageId saqlangan — bosqich voronkasi orqali topamiz.
      ...(filters.pipelineId
        ? { OR: [{ pipelineId: filters.pipelineId }, { pipelineId: null, stage: { pipelineId: filters.pipelineId } }] }
        : {}),
      ...(stageIds.length > 0 ? { stageId: { in: stageIds } } : {}),
      ...(filters.kind ? { kind: filters.kind } : {}),
      ...(filters.enabled !== undefined ? { enabled: filters.enabled } : {}),
    },
    include: automationRuleInclude,
    orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
  })

  return rules.map(normalizeRuleStageId)
}

export async function findAutomationRuleById(workspaceId: string, id: string) {
  const rule = await prisma.automationRule.findFirst({
    where: { id, workspaceId },
    include: automationRuleInclude,
  })

  return rule ? normalizeRuleStageId(rule) : null
}

export async function createAutomationRule(input: AutomationRuleCreateInput) {
  const rule = await prisma.automationRule.create({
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

  return normalizeRuleStageId(rule)
}

export async function updateAutomationRule(
  workspaceId: string,
  id: string,
  input: AutomationRuleUpdateInput
) {
  const updatedRule = await prisma.$transaction(async (tx) => {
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

  return updatedRule ? normalizeRuleStageId(updatedRule) : null
}

export async function deleteAutomationRule(workspaceId: string, id: string): Promise<boolean> {
  const deleted = await prisma.automationRule.deleteMany({
    where: { id, workspaceId },
  })

  return deleted.count > 0
}

// ============ Validatsiya uchun o'qish so'rovlari (S25/S29) ============

export async function countAutomationRules(workspaceId: string): Promise<number> {
  return prisma.automationRule.count({ where: { workspaceId } })
}

export async function findWorkspaceMemberUserIds(workspaceId: string, userIds: string[]): Promise<string[]> {
  if (userIds.length === 0) return []
  const members = await prisma.workspaceMember.findMany({
    where: { workspaceId, userId: { in: userIds } },
    select: { userId: true },
  })
  return members.map((member) => member.userId)
}

export async function findWorkspaceStageIds(workspaceId: string, stageIds: string[]): Promise<string[]> {
  if (stageIds.length === 0) return []
  const stages = await prisma.stage.findMany({
    where: { workspaceId, id: { in: stageIds }, deletedAt: null },
    select: { id: true },
  })
  return stages.map((stage) => stage.id)
}

export async function findWorkspacePipelineIds(workspaceId: string, pipelineIds: string[]): Promise<string[]> {
  if (pipelineIds.length === 0) return []
  const pipelines = await prisma.pipeline.findMany({
    where: { workspaceId, id: { in: pipelineIds }, deletedAt: null },
    select: { id: true },
  })
  return pipelines.map((pipeline) => pipeline.id)
}

/** Berilgan bosqich yoki voronka lidlarnikimi */
export async function isLeadPipelineScope(workspaceId: string, stageIds: string[], pipelineIds: string[]): Promise<boolean> {
  if (stageIds.length === 0 && pipelineIds.length === 0) return false
  const pipeline = await prisma.pipeline.findFirst({
    where: {
      workspaceId,
      entityType: "leads",
      OR: [{ id: { in: pipelineIds } }, { stages: { some: { id: { in: stageIds } } } }],
    },
    select: { id: true },
  })
  return pipeline !== null
}

export async function findWorkspaceOrgUnitIds(workspaceId: string, orgUnitIds: string[]): Promise<string[]> {
  if (orgUnitIds.length === 0) return []
  const orgUnits = await prisma.orgUnit.findMany({
    where: { workspaceId, id: { in: orgUnitIds } },
    select: { id: true },
  })
  return orgUnits.map((orgUnit) => orgUnit.id)
}
