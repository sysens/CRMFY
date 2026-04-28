import type { Program, University } from "./types"
import type { UniversityTableRow } from "./table-types"

export const ALL_UNIVERSITY_FILTER_VALUE = "all"

export type TuitionRange = [number, number]

export interface UniversityFilters {
  search: string
  tuitionRange: TuitionRange
  universityId: string
  faculty: string
  degree: string
  language: string
  durationYears: string
  onlyActivePrograms: boolean
}

export interface UniversityFilterOption {
  value: string
  label: string
}

export interface UniversityFilterOptions {
  feeBounds: TuitionRange
  universities: UniversityFilterOption[]
  faculties: UniversityFilterOption[]
  degrees: UniversityFilterOption[]
  languages: UniversityFilterOption[]
  durations: UniversityFilterOption[]
  matchedProgramCount: number
}

const DEFAULT_FEE_BOUNDS: TuitionRange = [0, 100000]

function getUniversityCollections(university: University | null | undefined) {
  return {
    faculties: Array.isArray(university?.faculties) ? university.faculties : [],
    programs: Array.isArray(university?.programs) ? university.programs : [],
    customFields: Array.isArray(university?.customFields) ? university.customFields : [],
  }
}

export function mergeEditingUniversity(current: University | null, next: University): University {
  const currentCollections = getUniversityCollections(current)
  const nextCollections = getUniversityCollections(next)

  return {
    ...current,
    ...next,
    faculties:
      nextCollections.faculties.length > 0 || currentCollections.faculties.length === 0
        ? nextCollections.faculties
        : currentCollections.faculties,
    programs:
      nextCollections.programs.length > 0 || currentCollections.programs.length === 0
        ? nextCollections.programs
        : currentCollections.programs,
    customFields:
      nextCollections.customFields.length > 0 || currentCollections.customFields.length === 0
        ? nextCollections.customFields
        : currentCollections.customFields,
  }
}

function normalize(value: string | null | undefined): string {
  return value?.trim().toLocaleLowerCase("uz-Latn-UZ") ?? ""
}

function includesText(value: string | null | undefined, search: string): boolean {
  return normalize(value).includes(search)
}

function formatDurationLabel(years: string): string {
  return `${years} yil`
}

function sortText(left: string, right: string): number {
  return left.localeCompare(right, "uz-Latn-UZ")
}

function buildOptions(values: Iterable<string>, labelFormatter?: (value: string) => string): UniversityFilterOption[] {
  return Array.from(new Set(Array.from(values).filter(Boolean)))
    .sort(sortText)
    .map((value) => ({
      value,
      label: labelFormatter ? labelFormatter(value) : value,
    }))
}

export function buildFeeBounds(universities: University[]): TuitionRange {
  const fees = universities
    .flatMap((university) => university.programs)
    .map((program) => program.tuitionFee)
    .filter((fee): fee is number => typeof fee === "number" && Number.isFinite(fee) && fee >= 0)

  if (fees.length === 0) return DEFAULT_FEE_BOUNDS

  const maxFee = Math.max(...fees)
  const roundedMax = Math.ceil(maxFee / 1000) * 1000
  return [0, Math.max(DEFAULT_FEE_BOUNDS[1], roundedMax)]
}

export function buildInitialUniversityFilters(feeBounds: TuitionRange): UniversityFilters {
  return {
    search: "",
    tuitionRange: feeBounds,
    universityId: ALL_UNIVERSITY_FILTER_VALUE,
    faculty: ALL_UNIVERSITY_FILTER_VALUE,
    degree: ALL_UNIVERSITY_FILTER_VALUE,
    language: ALL_UNIVERSITY_FILTER_VALUE,
    durationYears: ALL_UNIVERSITY_FILTER_VALUE,
    onlyActivePrograms: false,
  }
}

export function hasProgramFilters(filters: UniversityFilters, feeBounds: TuitionRange): boolean {
  return (
    filters.universityId !== ALL_UNIVERSITY_FILTER_VALUE ||
    filters.faculty !== ALL_UNIVERSITY_FILTER_VALUE ||
    filters.degree !== ALL_UNIVERSITY_FILTER_VALUE ||
    filters.language !== ALL_UNIVERSITY_FILTER_VALUE ||
    filters.durationYears !== ALL_UNIVERSITY_FILTER_VALUE ||
    filters.onlyActivePrograms ||
    filters.tuitionRange[0] > feeBounds[0] ||
    filters.tuitionRange[1] < feeBounds[1]
  )
}

function programMatchesFilters(
  program: Program,
  filters: UniversityFilters,
  feeBounds: TuitionRange,
  normalizedSearch: string,
  universityNameMatchesSearch: boolean
): boolean {
  if (filters.onlyActivePrograms && !program.isActive) return false
  if (filters.faculty !== ALL_UNIVERSITY_FILTER_VALUE && program.faculty?.name !== filters.faculty) return false
  if (filters.degree !== ALL_UNIVERSITY_FILTER_VALUE && program.degree !== filters.degree) return false
  if (filters.language !== ALL_UNIVERSITY_FILTER_VALUE && program.language !== filters.language) return false
  if (filters.durationYears !== ALL_UNIVERSITY_FILTER_VALUE && String(program.durationYears) !== filters.durationYears) {
    return false
  }

  const feeFilterActive = filters.tuitionRange[0] > feeBounds[0] || filters.tuitionRange[1] < feeBounds[1]
  if (feeFilterActive) {
    const fee = program.tuitionFee
    if (typeof fee !== "number" || fee < filters.tuitionRange[0] || fee > filters.tuitionRange[1]) {
      return false
    }
  }

  if (!normalizedSearch || universityNameMatchesSearch) return true

  return (
    includesText(program.name, normalizedSearch) ||
    includesText(program.degree, normalizedSearch) ||
    includesText(program.language, normalizedSearch) ||
    includesText(program.faculty?.name, normalizedSearch)
  )
}

export function filterUniversities(
  universities: University[],
  filters: UniversityFilters,
  feeBounds: TuitionRange
): UniversityTableRow[] {
  const normalizedSearch = normalize(filters.search)
  const programFilterActive = hasProgramFilters(filters, feeBounds)

  return universities.filter((university) => {
    if (filters.universityId !== ALL_UNIVERSITY_FILTER_VALUE && university.id !== filters.universityId) {
      return false
    }

    const universityNameMatchesSearch =
      !normalizedSearch ||
      includesText(university.name, normalizedSearch) ||
      includesText(university.country, normalizedSearch)

    const matchingPrograms = university.programs.filter((program) =>
      programMatchesFilters(program, filters, feeBounds, normalizedSearch, universityNameMatchesSearch)
    )

    if (programFilterActive) {
      return matchingPrograms.length > 0
    }

    return universityNameMatchesSearch || matchingPrograms.length > 0
  })
}

export function buildUniversityFilterOptions(
  universities: University[],
  filters: UniversityFilters,
  feeBounds: TuitionRange
): UniversityFilterOptions {
  const normalizedSearch = normalize(filters.search)
  const programs = universities.flatMap((university) => university.programs)
  const facultyNames = [
    ...universities.flatMap((university) => university.faculties.map((faculty) => faculty.name)),
    ...programs.map((program) => program.faculty?.name ?? ""),
  ]
  const filteredUniversities = filterUniversities(universities, filters, feeBounds)
  const matchedProgramCount = filteredUniversities.reduce((total, university) => {
    const universityNameMatchesSearch =
      !normalizedSearch ||
      includesText(university.name, normalizedSearch) ||
      includesText(university.country, normalizedSearch)

    return (
      total +
      university.programs.filter((program) =>
        programMatchesFilters(program, filters, feeBounds, normalizedSearch, universityNameMatchesSearch)
      ).length
    )
  }, 0)

  return {
    feeBounds,
    universities: universities.map((university) => ({ value: university.id, label: university.name })),
    faculties: buildOptions(facultyNames),
    degrees: buildOptions(programs.map((program) => program.degree)),
    languages: buildOptions(programs.map((program) => program.language)),
    durations: buildOptions(programs.map((program) => String(program.durationYears)), formatDurationLabel),
    matchedProgramCount,
  }
}
