import { prisma } from "@/lib/server/db"
import { orgStructureService } from "@/lib/server/services/org-structure"
import { BOARD_TOP_ORDER, isClosingStatus } from "./deal.enums"
import { invalidateDealCaches } from "./deal.service"
import { getEffectiveDealStatus } from "./stage-status"

export interface DealStageMove {
  fromStageId: string
  toStageId: string
  fromPipelineId: string
  toPipelineId: string
}

export function resolveClosedAtTransition(
  previousStatus: string,
  nextStatus: string,
  now: Date
): { closedAt?: Date | null } {
  if (previousStatus === nextStatus) return {}
  if (isClosingStatus(nextStatus)) return { closedAt: now }
  if (isClosingStatus(previousStatus)) return { closedAt: null }
  return {}
}

/**
 * Robot, trigger va workflow uchun bitimni bosqichga o'tkazish. Qo'lda ko'chirish
 * (dealService.moveStage) bilan bir xil: status, closedAt, orgUnit va boardOrder ham yangilanadi.
 * Event/timeline chaqiruvchida. Bitim allaqachon o'sha bosqichda, o'chirilgan, `expectedStageId`dan
 * ketgan yoki bosqich topilmasa — null.
 */
export async function moveDealToStage(input: {
  workspaceId: string
  dealId: string
  stageId: string
  expectedStageId?: string
}): Promise<DealStageMove | null> {
  const { workspaceId, dealId, stageId, expectedStageId } = input
  const [stage, deal] = await Promise.all([
    prisma.stage.findFirst({
      // Voronka o'chirilganda bosqichlari o'chirilmaydi; lid voronkasidagi bitim hech qaysi doskada ko'rinmaydi
      where: { id: stageId, workspaceId, deletedAt: null, pipeline: { deletedAt: null, entityType: "deals" } },
      select: { id: true, name: true, stageType: true, pipelineId: true, pipeline: { select: { orgUnitId: true } } },
    }),
    prisma.deal.findFirst({
      where: { id: dealId, workspaceId, deletedAt: null },
      select: { stageId: true, pipelineId: true, status: true },
    }),
  ])
  if (!stage || !deal || deal.stageId === stage.id) return null
  if (expectedStageId && deal.stageId !== expectedStageId) return null

  const now = new Date()
  const status = getEffectiveDealStatus(stage.stageType, stage.name)
  const updated = await prisma.deal.updateMany({
    where: { id: dealId, workspaceId, stageId: deal.stageId, deletedAt: null },
    data: {
      stageId: stage.id,
      pipelineId: stage.pipelineId,
      orgUnitId: stage.pipeline.orgUnitId ?? (await orgStructureService.getWorkspaceRootOrgUnitId(workspaceId)),
      status,
      stageChangedAt: now,
      boardOrder: BOARD_TOP_ORDER,
      version: { increment: 1 },
      ...resolveClosedAtTransition(deal.status, status, now),
    },
  })
  // Parallel o'zgarish: bitim shu orada boshqa bosqichga o'tgan
  if (updated.count === 0) return null

  await invalidateDealCaches(workspaceId, [dealId], [deal.pipelineId, stage.pipelineId])
  return {
    fromStageId: deal.stageId,
    toStageId: stage.id,
    fromPipelineId: deal.pipelineId,
    toPipelineId: stage.pipelineId,
  }
}

/** Bosqichni o'zgartirmasdan statusni yozadi; closedAt statusga mos yangilanadi */
export async function changeDealStatus(workspaceId: string, dealId: string, status: string): Promise<void> {
  const deal = await prisma.deal.findFirst({
    where: { id: dealId, workspaceId },
    select: { status: true, pipelineId: true },
  })
  if (!deal || deal.status === status) return

  await prisma.deal.update({
    where: { id: dealId, workspaceId },
    data: { status, version: { increment: 1 }, ...resolveClosedAtTransition(deal.status, status, new Date()) },
  })
  await invalidateDealCaches(workspaceId, [dealId], [deal.pipelineId])
}
