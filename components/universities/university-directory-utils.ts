import type { University } from "./types"
import type { UniversityTableRow } from "./table-types"
import {
  ALL_UNIVERSITY_FILTER_VALUE,
  filterUniversities,
  hasProgramFilters,
  matchesSearch,
  programMatchesFilters,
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

function universityMatchesFilter(university: University, filters: UniversityFilters): boolean {
  return filters.universityId === ALL_UNIVERSITY_FILTER_VALUE || university.id === filters.universityId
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
  return universities
    .filter((university) => universityMatchesFilter(university, filters))
    .flatMap((university) =>
      university.programs
        .filter((program) => programMatchesFilters(program, university, filters, feeBounds))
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
          programMatchesFilters(program, university, filters, feeBounds)
        )
        const facultyMatchesSearch = matchesSearch(
          filters.search,
          faculty.name,
          university.name,
          university.country
        )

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
