import { StageType } from "@prisma/client"

export interface StageMigrationSnapshot {
  id: string
  pipelineId: string
  name: string
  order: number
  stageType: StageType
  deletedAt: Date | null
}

function compareStageOrder(left: StageMigrationSnapshot, right: StageMigrationSnapshot): number {
  if (left.order !== right.order) {
    return left.order - right.order
  }

  return left.id.localeCompare(right.id)
}

export function pickStageMigrationTarget(
  stageId: string,
  stages: StageMigrationSnapshot[]
): StageMigrationSnapshot | null {
  const orderedStages = [...stages].sort(compareStageOrder)
  const sourceStage = orderedStages.find((stage) => stage.id === stageId) ?? null

  if (!sourceStage) {
    return null
  }

  const activeSiblingStages = orderedStages.filter(
    (stage) => stage.pipelineId === sourceStage.pipelineId && stage.deletedAt === null && stage.id !== sourceStage.id
  )

  if (activeSiblingStages.length === 0) {
    return null
  }

  const nextStage = activeSiblingStages.find((stage) => compareStageOrder(stage, sourceStage) > 0)
  if (nextStage) {
    return nextStage
  }

  return activeSiblingStages[activeSiblingStages.length - 1] ?? null
}
