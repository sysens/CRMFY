import type { ApplicationStatus } from "@/lib/shared/prisma-enums"

import type { University } from "./types"

export interface UniversityTableRow extends University {
  uniqueStudentCount?: number
  _count?: { applications: number; faculties?: number; programs?: number }
}

export interface UniversityPdfPreviewTarget {
  universityId: string
  universityName: string
  brochurePdfUrl: string | null
  brochurePdfFileName: string | null
  brochurePdfSizeBytes: number | null
}

export interface DealStageInfo {
  id: string
  name: string
  color: string | null
}

export interface ApplicationTableRow {
  id: string
  contactId: string
  contact: {
    id: string
    name: string | null
    email: string | null
    phone: string | null
  }
  university: { id: string; name: string; city: string }
  program: {
    id: string
    name: string
    degree: string
    facultyId?: string | null
    faculty?: { id: string; name: string } | null
  }
  status: ApplicationStatus
  deal: {
    id: string
    title: string
    stageId: string
    stage: DealStageInfo
  } | null
}
