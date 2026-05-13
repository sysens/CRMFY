import type { University } from "./types"
import type { UniversityTableRow } from "./table-types"
import {
  ALL_UNIVERSITY_FILTER_VALUE,
  filterUniversities,
  hasProgramFilters,
  type TuitionRange,
  type UniversityFilters,
} from "./university-filter-utils"

export type UniversityDirectoryMode = "universities" | "programs" | "faculties"

export interface UniversityDirectoryModeOption {
  value: UniversityDirectoryMode
  label: string
}

export interface UniversityDirectoryRow {
  id: string
  mode: UniversityDirectoryMode
  name: string
  universityId: string
  universityName: string
  logoUrl: string | null
  isActive: boolean
  brochurePdfUrl: string | null
  brochurePdfFileName: string | null
  brochurePdfSizeBytes: number | null
  uniqueStudentCount: number
  applicationCount: number
  facultyCount: number
  programCount: number
  facultyName: string | null
  degree: string | null
  language: string | null
  durationYears: number | null
  tuitionFee: number | null
  currency: string | null
  sourceUniversity: UniversityTableRow
}

export const UNIVERSITY_DIRECTORY_MODE_OPTIONS: UniversityDirectoryModeOption[] = [
  { value: "universities", label: "Universitetlar" },
  { value: "programs", label: "Dasturlar" },
  { value: "faculties", label: "Fakultetlar" },
]

function normalize(value: string | null | undefined): string {
  return value?.trim().toLocaleLowerCase("uz-Latn-UZ") ?? ""
}

function includesText(value: string | null | undefined, search: string): boolean {
  return normalize(value).includes(search)
}

function universityMatchesFilter(university: University, filters: UniversityFilters): boolean {
  return filters.universityId === ALL_UNIVERSITY_FILTER_VALUE || university.id === filters.universityId
}

function feeMatchesFilter(programFee: number | null, filters: UniversityFilters, feeBounds: TuitionRange): boolean {
  const feeFilterActive = filters.tuitionRange[0] > feeBounds[0] || filters.tuitionRange[1] < feeBounds[1]
  if (!feeFilterActive) {
    return true
  }

  return typeof programFee === "number" && programFee >= filters.tuitionRange[0] && programFee <= filters.tuitionRange[1]
}

function programMatchesDirectoryFilters(
  program: University["programs"][number],
  university: University,
  filters: UniversityFilters,
  feeBounds: TuitionRange,
  normalizedSearch: string
): boolean {
  if (filters.onlyActivePrograms && !program.isActive) return false
  if (filters.faculty !== ALL_UNIVERSITY_FILTER_VALUE && program.faculty?.name !== filters.faculty) return false
  if (filters.degree !== ALL_UNIVERSITY_FILTER_VALUE && program.degree !== filters.degree) return false
  if (filters.language !== ALL_UNIVERSITY_FILTER_VALUE && program.language !== filters.language) return false
  if (filters.durationYears !== ALL_UNIVERSITY_FILTER_VALUE && String(program.durationYears) !== filters.durationYears) {
    return false
  }
  if (!feeMatchesFilter(program.tuitionFee, filters, feeBounds)) return false

  if (!normalizedSearch) {
    return true
  }

  return (
    includesText(program.name, normalizedSearch) ||
    includesText(program.degree, normalizedSearch) ||
    includesText(program.language, normalizedSearch) ||
    includesText(program.faculty?.name, normalizedSearch) ||
    includesText(university.name, normalizedSearch) ||
    includesText(university.country, normalizedSearch)
  )
}

function buildUniversityRow(university: UniversityTableRow): UniversityDirectoryRow {
  return {
    id: university.id,
    mode: "universities",
    name: university.name,
    universityId: university.id,
    universityName: university.name,
    logoUrl: university.logoUrl,
    isActive: university.isActive,
    brochurePdfUrl: university.brochurePdfUrl,
    brochurePdfFileName: university.brochurePdfFileName,
    brochurePdfSizeBytes: university.brochurePdfSizeBytes,
    uniqueStudentCount: university.uniqueStudentCount ?? 0,
    applicationCount: university._count?.applications ?? 0,
    facultyCount: university._count?.faculties ?? university.faculties.length,
    programCount: university._count?.programs ?? university.programs.length,
    facultyName: null,
    degree: null,
    language: null,
    durationYears: null,
    tuitionFee: null,
    currency: null,
    sourceUniversity: university,
  }
}

function buildProgramRows(
  universities: UniversityTableRow[],
  filters: UniversityFilters,
  feeBounds: TuitionRange
): UniversityDirectoryRow[] {
  const normalizedSearch = normalize(filters.search)

  return universities
    .filter((university) => universityMatchesFilter(university, filters))
    .flatMap((university) =>
      university.programs
        .filter((program) => programMatchesDirectoryFilters(program, university, filters, feeBounds, normalizedSearch))
        .map((program) => ({
          id: program.id,
          mode: "programs" as const,
          name: program.name,
          universityId: university.id,
          universityName: university.name,
          logoUrl: university.logoUrl,
          isActive: program.isActive,
          brochurePdfUrl: university.brochurePdfUrl,
          brochurePdfFileName: university.brochurePdfFileName,
          brochurePdfSizeBytes: university.brochurePdfSizeBytes,
          uniqueStudentCount: 0,
          applicationCount: university._count?.applications ?? 0,
          facultyCount: university.faculties.length,
          programCount: 1,
          facultyName: program.faculty?.name ?? null,
          degree: program.degree,
          language: program.language,
          durationYears: program.durationYears,
          tuitionFee: program.tuitionFee,
          currency: program.currency,
          sourceUniversity: university,
        }))
    )
}

function buildFacultyRows(
  universities: UniversityTableRow[],
  filters: UniversityFilters,
  feeBounds: TuitionRange
): UniversityDirectoryRow[] {
  const normalizedSearch = normalize(filters.search)
  const programFilterActive = hasProgramFilters(filters, feeBounds)

  return universities
    .filter((university) => universityMatchesFilter(university, filters))
    .flatMap((university) =>
      university.faculties.flatMap((faculty) => {
        if (filters.faculty !== ALL_UNIVERSITY_FILTER_VALUE && faculty.name !== filters.faculty) {
          return []
        }

        const facultyPrograms = university.programs.filter((program) => program.facultyId === faculty.id)
        const matchingPrograms = facultyPrograms.filter((program) =>
          programMatchesDirectoryFilters(program, university, filters, feeBounds, normalizedSearch)
        )
        const facultyMatchesSearch =
          !normalizedSearch ||
          includesText(faculty.name, normalizedSearch) ||
          includesText(university.name, normalizedSearch) ||
          includesText(university.country, normalizedSearch)

        if (programFilterActive && matchingPrograms.length === 0) return []
        if (!programFilterActive && !facultyMatchesSearch && matchingPrograms.length === 0) return []

        return [{
          id: `${university.id}:${faculty.id}`,
          mode: "faculties" as const,
          name: faculty.name,
          universityId: university.id,
          universityName: university.name,
          logoUrl: university.logoUrl,
          isActive: university.isActive,
          brochurePdfUrl: university.brochurePdfUrl,
          brochurePdfFileName: university.brochurePdfFileName,
          brochurePdfSizeBytes: university.brochurePdfSizeBytes,
          uniqueStudentCount: 0,
          applicationCount: university._count?.applications ?? 0,
          facultyCount: 1,
          programCount: facultyPrograms.length,
          facultyName: faculty.name,
          degree: null,
          language: null,
          durationYears: null,
          tuitionFee: null,
          currency: null,
          sourceUniversity: university,
        }]
      })
    )
}

export function buildUniversityDirectoryRows(
  universities: University[],
  filters: UniversityFilters,
  feeBounds: TuitionRange,
  mode: UniversityDirectoryMode
): UniversityDirectoryRow[] {
  if (mode === "universities") {
    return filterUniversities(universities, filters, feeBounds).map(buildUniversityRow)
  }
  const tableRows = universities as UniversityTableRow[]
  if (mode === "programs") {
    return buildProgramRows(tableRows, filters, feeBounds)
  }
  return buildFacultyRows(tableRows, filters, feeBounds)
}

export function getDirectoryResultLabel(mode: UniversityDirectoryMode, count: number): string {
  if (mode === "programs") return `${count} ta dastur topildi`
  if (mode === "faculties") return `${count} ta fakultet topildi`
  return `${count} ta universitet topildi`
}
