import { StageType } from "@/lib/shared/prisma-enums"

import { normalizeLeadStageId } from "@/lib/server/lead-stages"

export interface WebformLeadStage {
  id: string
  name: string
  stageType: StageType
}

const SEMANTIC_LEAD_STAGE_IDS = new Set(["UNASSIGNED", "NEW", "CONTACTED", "CONVERTED", "JUNK"])

export function deriveLeadStatusFromStage(stage: WebformLeadStage | null | undefined): string {
  if (!stage) {
    return "NEW"
  }

  const normalizedStageId = normalizeLeadStageId(stage.id)
  if (normalizedStageId && SEMANTIC_LEAD_STAGE_IDS.has(normalizedStageId)) {
    return normalizedStageId
  }

  if (stage.stageType === StageType.won) {
    return "CONVERTED"
  }

  if (stage.stageType === StageType.lost) {
    return "JUNK"
  }

  return normalizedStageId ?? stage.id
}

/** Yakuniy bosqichdagi yangi lid doskada ko'rinmaydi yoki darhol "Keraksiz" bo'ladi — formaga tanlab bo'lmaydi */
export function isClosedWebformStage(stage: WebformLeadStage): boolean {
  return (
    stage.stageType === StageType.won ||
    stage.stageType === StageType.lost ||
    ["CONVERTED", "JUNK"].includes(deriveLeadStatusFromStage(stage))
  )
}
