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

export interface ProgramDegreeOption {
  id: string
  name: string
  order: number
}

export interface UniversityPdfValue {
  url: string
  fileName: string
  sizeBytes: number
}

export interface Program {
  id: string
  facultyId: string | null
  faculty?: Faculty | null
  name: string
  degree: string
  language: string
  hasDiplomaThesis: boolean
  durationYears: number
  tuitionFee: number | null
  currency: string
  description: string | null
  requirements: string | null
  isActive: boolean
}

export interface FacultySelectOption {
  value: string
  label: string
}

export interface ProgramGroupSource {
  id: string
  degree: string
}

export interface ProgramGroupDraft {
  id?: string
  name: string
  facultyValue: string | null
  facultyLabel: string | null
  degrees: string[]
  language: string
  hasDiplomaThesis: boolean
  durationYears: number
  tuitionFee: number | null
  currency: string
  description: string | null
  requirements: string | null
  isActive: boolean
}

export interface UniversityProgramGroup extends ProgramGroupDraft {
  id: string
  sourcePrograms: ProgramGroupSource[]
}

export interface University {
  id: string
  name: string
  country: string
  city: string
  website: string | null
  logoUrl: string | null
  brochurePdfUrl: string | null
  brochurePdfFileName: string | null
  brochurePdfSizeBytes: number | null
  description: string | null
  isActive: boolean
  faculties: Faculty[]
  programs: Program[]
  customFields: UniversityCustomFieldEntry[]
  uniqueStudentCount?: number
  _count?: { applications: number; faculties?: number; programs?: number }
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
  degree: string
  language: string
  hasDiplomaThesis: boolean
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
  brochurePdfUrl: string | null
  brochurePdfFileName: string | null
  brochurePdfSizeBytes: number | null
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
  brochurePdfUrl: string | null
  brochurePdfFileName: string | null
  brochurePdfSizeBytes: number | null
  description: string | null
  isActive: boolean
  customFields: UniversityCustomFieldPayload[]
}

export interface FacultyPayload {
  name: string
}

export interface ProgramGroupPayload {
  name: string
  facultyId: string | null
  degrees: string[]
  language: string
  hasDiplomaThesis: boolean
  durationYears: number
  tuitionFee: number | null
  currency: string
  description: string | null
  requirements: string | null
  isActive: boolean
}

export interface ProgramGroupUpdatePayload extends ProgramGroupPayload {
  sourceProgramIds: string[]
}
