import { ApplicationStatus, type ApplicationStatus as ApplicationStatusValue, type StageType } from "@/lib/shared/prisma-enums"

export type ApplicationWorkflowStageDefinition = {
  status: ApplicationStatusValue
  name: string
  color: string
  stageType: StageType
}

export const APPLICATION_WORKFLOW_STAGE_DEFINITIONS: readonly ApplicationWorkflowStageDefinition[] = [
  {
    status: ApplicationStatus.PREPARING,
    name: "Yangi ariza",
    color: "#0ea5e9",
    stageType: "normal",
  },
  {
    status: ApplicationStatus.DOCUMENTS_COLLECTING,
    name: "Hujjatlar yig'ilmoqda",
    color: "#f59e0b",
    stageType: "normal",
  },
  {
    status: ApplicationStatus.SUBMITTED,
    name: "Topshirildi",
    color: "#6366f1",
    stageType: "normal",
  },
  {
    status: ApplicationStatus.UNDER_REVIEW,
    name: "Tekshiruvda",
    color: "#8b5cf6",
    stageType: "normal",
  },
  {
    status: ApplicationStatus.INTERVIEW_SCHEDULED,
    name: "Intervyu belgilandi",
    color: "#14b8a6",
    stageType: "normal",
  },
  {
    status: ApplicationStatus.ACCEPTED,
    name: "Qabul qilindi",
    color: "#22c55e",
    stageType: "normal",
  },
  {
    status: ApplicationStatus.ENROLLED,
    name: "O'qishga yozildi",
    color: "#16a34a",
    stageType: "won",
  },
  {
    status: ApplicationStatus.REJECTED,
    name: "Rad etildi",
    color: "#ef4444",
    stageType: "lost",
  },
  {
    status: ApplicationStatus.CANCELLED,
    name: "Bekor qilindi",
    color: "#94a3b8",
    stageType: "lost",
  },
] as const

export function getApplicationWorkflowStageDefinition(
  status: ApplicationStatusValue
): ApplicationWorkflowStageDefinition {
  return (
    APPLICATION_WORKFLOW_STAGE_DEFINITIONS.find((definition) => definition.status === status) ??
    APPLICATION_WORKFLOW_STAGE_DEFINITIONS[0]
  )
}

export function getApplicationWorkflowStageIndex(status: ApplicationStatusValue): number {
  const index = APPLICATION_WORKFLOW_STAGE_DEFINITIONS.findIndex(
    (definition) => definition.status === status
  )

  return index >= 0 ? index : 0
}

export function getApplicationWorkflowStatusByIndex(index: number): ApplicationStatusValue {
  if (index < 0) {
    return APPLICATION_WORKFLOW_STAGE_DEFINITIONS[0].status
  }

  return (
    APPLICATION_WORKFLOW_STAGE_DEFINITIONS[index]?.status ??
    APPLICATION_WORKFLOW_STAGE_DEFINITIONS[APPLICATION_WORKFLOW_STAGE_DEFINITIONS.length - 1].status
  )
}
