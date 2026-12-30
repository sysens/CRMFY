import { prisma } from "../db"
import { emitEvent, recordTimelineEvent } from "../events"
import { moveDealToStage } from "@/lib/server/services/deal/deal-transition"
import { softDeleteDealCascade } from "@/lib/server/services/deal/deal.repository"
import { TIMELINE_ENTITY_DEAL } from "./crm-action-utils"
import type {
  ChangePipelineActionConfig,
  ChangeStageActionConfig,
  DeleteCrmItemActionConfig,
} from "./schemas"
import type { AutomationContext } from "./types"

export async function handleChangeStageAction(config: ChangeStageActionConfig, { ctx, deal }: AutomationContext) {
  const move = await moveDealToStage({ workspaceId: ctx.workspaceId, dealId: deal.id, stageId: config.stageId })
  if (!move) return

  const payload = { ...move, via: "automation" }

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_DEAL,
    entityId: deal.id,
    type: "automation.stage_changed",
    payload,
  })

  await emitEvent({
    name: "deal.stage_changed",
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_DEAL,
    entityId: deal.id,
    payload,
  })
}

export async function handleChangePipelineAction(config: ChangePipelineActionConfig, context: AutomationContext) {
  const { ctx } = context
  const pipeline = await prisma.pipeline.findFirst({
    where: { id: config.pipelineId, workspaceId: ctx.workspaceId, deletedAt: null },
    select: { id: true },
  })
  if (!pipeline) return

  const stage = config.stageId
    ? await prisma.stage.findFirst({
        where: { id: config.stageId, workspaceId: ctx.workspaceId, pipelineId: pipeline.id, deletedAt: null },
        select: { id: true },
      })
    : await prisma.stage.findFirst({
        where: { workspaceId: ctx.workspaceId, pipelineId: pipeline.id, deletedAt: null },
        orderBy: { order: "asc" },
        select: { id: true },
      })
  if (!stage) return

  await handleChangeStageAction({ stageId: stage.id }, context)
}

export async function handleDeleteCrmItemAction(_config: DeleteCrmItemActionConfig, { ctx, deal }: AutomationContext) {
  // Qo'lda o'chirishdagi kabi vazifa va izohlari ham savatchaga tushadi (va bitim bilan birga tiklanadi)
  if ((await softDeleteDealCascade(ctx.workspaceId, deal.id, new Date())) === 0) return

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_DEAL,
    entityId: deal.id,
    type: "automation.crm_item_soft_deleted",
    payload: { via: "automation", mode: "soft" },
  })
}
