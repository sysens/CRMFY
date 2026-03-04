import type { ProgramDegree } from "@prisma/client"

import type { CustomFieldFormValue } from "@/lib/client/custom-fields"

export type UniversityCustomFieldValue =
  | string
  | number
  | boolean
  | string[]
  | { url: string; text?: string }
  | null

export interface UniversityCustomFieldDefinition {
  id: string
  key: string
  label: string
  type:
    | "text"
    | "number"
    | "date"
    | "boolean"
    | "single_select"
    | "multi_select"
    | "phone"
    | "email"
    | "file"
  optionsJson?: string[] | null
  required: boolean
  order: number
}

export interface UniversityCustomFieldEntry {
  id: string
  fieldId: string
  valueString: string | null
  valueNumber: string | null
  valueBool: boolean | null
  valueDate: string | null
  valueJson: string[] | { url: string; text?: string } | null
  field: UniversityCustomFieldDefinition
}

export interface Faculty {
  id: string
  name: string
}

export interface Program {
  id: string
  facultyId: string | null
  faculty?: Faculty | null
  name: string
  degree: ProgramDegree | string
  language: string
  durationYears: number
  tuitionFee: number | null
  currency: string
  description: string | null
  requirements: string | null
  isActive: boolean
}

export interface University {
  id: string
  name: string
  country: string
  city: string
  website: string | null
  logoUrl: string | null
  description: string | null
  isActive: boolean
  faculties: Faculty[]
  programs: Program[]
  customFields: UniversityCustomFieldEntry[]
  uniqueStudentCount?: number
  _count?: { applications: number }
}

export interface UniversityPermissions {
  canView: boolean
  canCreate: boolean
  canEdit: boolean
  canDelete: boolean
  canViewApplications: boolean
}

export interface UniversityCustomFieldPayload {
  fieldId: string
  value: CustomFieldFormValue
}

export interface UniversityProgramDraft {
  id?: string
  name: string
  facultyId: string | null
  facultyName?: string | null
  degree: ProgramDegree | string
  language: string
  durationYears: number
  tuitionFee: number | null
  currency: string
  description: string | null
  requirements: string | null
  isActive: boolean
}

export interface CreateUniversityPayload {
  name: string
  country: string
  city: string
  website: string | null
  logoUrl: string | null
  description: string | null
  isActive: boolean
  faculties: Array<{ name: string }>
  programs: UniversityProgramDraft[]
  customFields: UniversityCustomFieldPayload[]
}

export interface UpdateUniversityPayload {
  name: string
  country: string
  city: string
  website: string | null
  logoUrl: string | null
  description: string | null
  isActive: boolean
  customFields: UniversityCustomFieldPayload[]
}

export interface FacultyPayload {
  name: string
}

export interface ProgramPayload {
  name: string
  facultyId?: string | null
  degree: ProgramDegree | string
  language: string
  durationYears: number
  tuitionFee: number | null
  currency: string
  description: string | null
  requirements: string | null
  isActive: boolean
}
