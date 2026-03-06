import { api } from "@/lib/client/api"

export interface ServiceTypeOption {
  id: string
  key: string
  name: string
  isSystem?: boolean
}

export interface UniversityOption {
  id: string
  name: string
}

export interface FacultyOption {
  id: string
  name: string
}

export interface ProgramOption {
  id: string
  name: string
  degree?: string
  facultyId?: string | null
}

export interface UniversityDetails extends UniversityOption {
  faculties: FacultyOption[]
  programs: ProgramOption[]
}

export async function fetchServiceTypes(): Promise<ServiceTypeOption[]> {
  const data = await api.request<{ serviceTypes?: ServiceTypeOption[] }>("/api/service-types")
  return Array.isArray(data.serviceTypes) ? data.serviceTypes : []
}

export async function fetchUniversitiesForPreference(): Promise<UniversityOption[]> {
  const data = await api.request<{ universities?: UniversityOption[] }>(
    "/api/universities?includeInactive=true"
  )
  return Array.isArray(data.universities) ? data.universities : []
}

export async function fetchUniversityDetails(universityId: string): Promise<UniversityDetails | null> {
  if (!universityId) return null

  const data = await api.request<{ university?: UniversityDetails }>(`/api/universities/${universityId}`)
  return data.university ?? null
}
