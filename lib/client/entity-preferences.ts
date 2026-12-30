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

/** Ro'yxatlarda faqat faollari keladi: yozuvda oldin tanlangani keyin nofaol qilingan bo'lsa ham nomi ko'rinib tursin */
export function withSavedOption<T extends { id: string }>(options: T[], saved: T | null | undefined): T[] {
  return saved && !options.some((option) => option.id === saved.id) ? [...options, saved] : options
}

export async function fetchServiceTypes(): Promise<ServiceTypeOption[]> {
  const data = await api.request<{ serviceTypes?: ServiceTypeOption[] }>("/api/service-types")
  return Array.isArray(data.serviceTypes) ? data.serviceTypes : []
}

export async function fetchUniversitiesForPreference(): Promise<UniversityOption[]> {
  const data = await api.request<{ universities?: UniversityOption[] }>("/api/universities")
  return Array.isArray(data.universities) ? data.universities : []
}

export async function fetchUniversityDetails(universityId: string): Promise<UniversityDetails | null> {
  if (!universityId) return null

  const data = await api.request<{ university?: UniversityDetails }>(
    `/api/universities/${universityId}?preferenceMode=true`
  )
  return data.university ?? null
}
