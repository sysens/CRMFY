import { type StageType } from "@/lib/shared/prisma-enums"
import { getEffectiveStageType } from "../deal/stage-status"

export interface StageMigrationSnapshot {
  id: string
  pipelineId: string
  name: string
  order: number
  stageType: StageType | null
  deletedAt: Date | null
}

function compareStageOrder(left: StageMigrationSnapshot, right: StageMigrationSnapshot): number {
  if (left.order !== right.order) {
    return left.order - right.order
  }

  return left.id.localeCompare(right.id)
}

/**
 * Faqat bir xil turdagi (faol/won/lost) bosqich tanlanadi — aks holda ochiq bitim yutilgan,
 * yutqazilgani esa yutilgan bo'lib qolardi. Mosi bo'lmasa — null.
 */
export function pickStageMigrationTarget(
  stageId: string,
  stages: StageMigrationSnapshot[]
): StageMigrationSnapshot | null {
  const orderedStages = [...stages].sort(compareStageOrder)
  const sourceStage = orderedStages.find((stage) => stage.id === stageId) ?? null

  if (!sourceStage) {
    return null
  }

  const sourceType = getEffectiveStageType(sourceStage.stageType, sourceStage.name)
  const activeSiblingStages = orderedStages.filter(
    (stage) =>
      stage.pipelineId === sourceStage.pipelineId &&
      stage.deletedAt === null &&
      stage.id !== sourceStage.id &&
      getEffectiveStageType(stage.stageType, stage.name) === sourceType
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
