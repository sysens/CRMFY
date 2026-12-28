"use client"

import { AutomationBuilderDialog } from "./automation/AutomationBuilderDialog"
import type { AutomationEntityType } from "./automation/automationEntityContext"
import type { AutomationStage } from "./automation/types"

interface StageAutomationModalProps {
  stageId: string | null
  pipelineId: string
  pipelineName?: string
  stages: AutomationStage[]
  isOpen: boolean
  onClose: () => void
  /** Robotlar qaysi board uchun: lid boardida faqat lid uchun xavfsiz amallar taklif qilinadi */
  entityType?: AutomationEntityType
}

export function StageAutomationModal({
  isOpen,
  onClose,
  pipelineId,
  pipelineName,
  stageId,
  stages,
  entityType = "deal",
}: StageAutomationModalProps) {
  return (
    <AutomationBuilderDialog
      open={isOpen}
      pipelineId={pipelineId}
      pipelineName={pipelineName}
      stages={stages}
      initialStageId={stageId}
      entityType={entityType}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    />
  )
}
