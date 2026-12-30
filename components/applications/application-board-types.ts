import type { ApplicationStatus } from "@/lib/shared/prisma-enums"

export type ApplicationBoardItem = {
  id: string
  status: ApplicationStatus
  notes: string | null
  createdAt: string
  updatedAt: string
  statusChangedAt: string
  submittedAt: string | null
  acceptedAt: string | null
  contact: {
    id: string
    name: string | null
    email: string | null
    phone: string | null
    avatarUrl: string | null
    randevuRegistrationNumber: string | null
    randevuDocumentNumber: string | null
  }
  university: {
    id: string
    name: string
    city: string
  }
  program: {
    id: string
    name: string
    degree: string
  }
  paymentCount: number
}

export type ApplicationBoardColumn = {
  status: ApplicationStatus
  title: string
  color: string
  stageType: string
  pipelineStageId: string | null
  applications: ApplicationBoardItem[]
}

export type ApplicationBoardResponse = {
  pipeline: {
    id: string
    name: string
    orgUnitId: string | null
    departmentId: string | null
  } | null
  columns: ApplicationBoardColumn[]
}
