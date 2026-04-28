"use client"

import { AutomationBuilderDialog } from "./automation/AutomationBuilderDialog"
import type { AutomationStage } from "./automation/types"

interface StageAutomationModalProps {
  stageId: string | null
  pipelineId: string
  pipelineName?: string
  stages: AutomationStage[]
  isOpen: boolean
  onClose: () => void
}

export function StageAutomationModal({
  isOpen,
  onClose,
  pipelineId,
  pipelineName,
  stageId,
  stages,
}: StageAutomationModalProps) {
  return (
    <AutomationBuilderDialog
      open={isOpen}
      pipelineId={pipelineId}
      pipelineName={pipelineName}
      stages={stages}
      initialStageId={stageId}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    />
  )
}
