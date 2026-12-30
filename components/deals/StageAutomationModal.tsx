"use client"

import useSWR from "swr"
import { api } from "@/lib/client/api"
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
  // Board ham shu kalitdan foydalanadi: ruxsatlar odatda keshda tayyor bo'ladi.
  const { data } = useSWR(
    "/api/me/permissions",
    (url: string) => api.request<{ permissions?: Record<string, Record<string, boolean>> }>(url),
    { revalidateOnFocus: false }
  )
  const permissions = data?.permissions?.automations
  return (
    <AutomationBuilderDialog
      open={isOpen}
      pipelineId={pipelineId}
      pipelineName={pipelineName}
      stages={stages}
      initialStageId={stageId}
      entityType={entityType}
      canCreate={!!permissions?.create}
      canEdit={!!permissions?.edit}
      canDelete={!!permissions?.delete}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    />
  )
}
