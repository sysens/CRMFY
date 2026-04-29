import { prisma } from "../db"
import { emitEvent, recordTimelineEvent } from "../events"
import { TIMELINE_ENTITY_DEAL } from "./crm-action-utils"
import type {
  ChangePipelineActionConfig,
  ChangeStageActionConfig,
  DeleteCrmItemActionConfig,
} from "./schemas"
import type { AutomationContext } from "./types"

export async function handleChangeStageAction(config: ChangeStageActionConfig, { ctx, deal }: AutomationContext) {
  if (deal.stageId === config.stageId) return

  const stage = await prisma.stage.findFirst({
    where: { id: config.stageId, workspaceId: ctx.workspaceId, deletedAt: null },
    select: { id: true, pipelineId: true },
  })
  if (!stage) return

  await prisma.deal.update({
    where: { id: deal.id, workspaceId: ctx.workspaceId },
    data: { stageId: stage.id, pipelineId: stage.pipelineId, stageChangedAt: new Date() },
  })

  const payload = {
    fromStageId: deal.stageId,
    toStageId: stage.id,
    fromPipelineId: deal.pipelineId,
    toPipelineId: stage.pipelineId,
    via: "automation",
  }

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
  await prisma.deal.update({
    where: { id: deal.id, workspaceId: ctx.workspaceId },
    data: { deletedAt: new Date() },
  })

  await recordTimelineEvent({
    workspaceId: ctx.workspaceId,
    entityType: TIMELINE_ENTITY_DEAL,
    entityId: deal.id,
    type: "automation.crm_item_soft_deleted",
    payload: { via: "automation", mode: "soft" },
  })
}
