import { DEFAULT_CURRENCY_CODE, normalizeCurrencyForStorage } from "@/lib/currency"

import { programLanguageLabel, splitProgramLanguages } from "./program-group-utils"
import type { Program, University } from "./types"
import type { UniversityTableRow } from "./table-types"

export const ALL_UNIVERSITY_FILTER_VALUE = "all"

export type TuitionRange = [number, number]

export interface UniversityFilters {
  search: string
  tuitionRange: TuitionRange
  /** To'lov oralig'i valyutasi; bo'sh bo'lsa resolveFeeCurrency tanlaydi */
  currency: string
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
  currencies: string[]
  universities: UniversityFilterOption[]
  faculties: UniversityFilterOption[]
  degrees: UniversityFilterOption[]
  languages: UniversityFilterOption[]
  durations: UniversityFilterOption[]
  matchedProgramCount: number
}

const DEFAULT_FEE_BOUNDS: TuitionRange = [0, 100000]

function normalize(value: string | null | undefined): string {
  return value?.trim().toLocaleLowerCase("uz-Latn-UZ") ?? ""
}

export function matchesSearch(search: string, ...values: Array<string | null | undefined>): boolean {
  const normalizedSearch = normalize(search)
  return values.some((value) => normalize(value).includes(normalizedSearch))
}

function formatDurationLabel(years: string): string {
  return `${years} yil`
}

function sortText(left: string, right: string): number {
  return left.localeCompare(right, "uz-Latn-UZ", { numeric: true })
}

function buildOptions(values: Iterable<string>, labelFormatter?: (value: string) => string): UniversityFilterOption[] {
  return Array.from(new Set(Array.from(values).filter(Boolean)))
    .sort(sortText)
    .map((value) => ({
      value,
      label: labelFormatter ? labelFormatter(value) : value,
    }))
}

/** To'lovi ko'rsatilgan dasturlar valyutalari, eng ko'p ishlatilgani birinchi */
function buildFeeCurrencies(universities: University[]): string[] {
  const counts = new Map<string, number>()
  for (const program of universities.flatMap((university) => university.programs)) {
    if (typeof program.tuitionFee !== "number") continue
    const currency = normalizeCurrencyForStorage(program.currency)
    counts.set(currency, (counts.get(currency) ?? 0) + 1)
  }

  return counts.size > 0
    ? Array.from(counts).sort(([, left], [, right]) => right - left).map(([currency]) => currency)
    : [DEFAULT_CURRENCY_CODE]
}

export function resolveFeeCurrency(universities: University[], currency: string): string {
  const currencies = buildFeeCurrencies(universities)
  return currencies.includes(currency) ? currency : currencies[0]
}

/** O'chirilgan yoki nomi o'zgargan qiymat ro'yxatni bo'sh qoldirmasin: filtri "barchasi"ga qaytadi */
export function resolveUniversityFilters(universities: University[], filters: UniversityFilters): UniversityFilters {
  const programs = universities.flatMap((university) => university.programs)
  const keepExisting = (value: string, existing: string[]) =>
    existing.includes(value) ? value : ALL_UNIVERSITY_FILTER_VALUE

  return {
    ...filters,
    currency: resolveFeeCurrency(universities, filters.currency),
    universityId: keepExisting(filters.universityId, universities.map((university) => university.id)),
    faculty: keepExisting(
      filters.faculty,
      universities.flatMap((university) => university.faculties.map((faculty) => faculty.name))
    ),
    degree: keepExisting(filters.degree, programs.map((program) => program.degree)),
    language: keepExisting(filters.language, programs.flatMap((program) => splitProgramLanguages(program.language))),
    durationYears: keepExisting(filters.durationYears, programs.map((program) => String(program.durationYears))),
  }
}

export function buildFeeBounds(universities: University[], currency: string): TuitionRange {
  const fees = universities
    .flatMap((university) => university.programs)
    .filter((program) => normalizeCurrencyForStorage(program.currency) === currency)
    .map((program) => program.tuitionFee)
    .filter((fee): fee is number => typeof fee === "number" && Number.isFinite(fee) && fee >= 0)

  if (fees.length === 0) return DEFAULT_FEE_BOUNDS

  const maxFee = Math.max(...fees)
  const roundedMax = Math.ceil(maxFee / 1000) * 1000
  return [0, Math.max(DEFAULT_FEE_BOUNDS[1], roundedMax)]
}

/** Chegaralar o'zgarganda: foydalanuvchi tegmagan chet yangi chegaraga ergashadi, tanlangani saqlanadi */
export function syncTuitionRange(
  range: TuitionRange,
  previousBounds: TuitionRange,
  nextBounds: TuitionRange
): TuitionRange {
  const clamp = (value: number) => Math.min(Math.max(value, nextBounds[0]), nextBounds[1])

  return [
    range[0] <= previousBounds[0] ? nextBounds[0] : clamp(range[0]),
    range[1] >= previousBounds[1] ? nextBounds[1] : clamp(range[1]),
  ]
}

export function buildInitialUniversityFilters(feeBounds: TuitionRange): UniversityFilters {
  return {
    search: "",
    tuitionRange: feeBounds,
    currency: "",
    universityId: ALL_UNIVERSITY_FILTER_VALUE,
    faculty: ALL_UNIVERSITY_FILTER_VALUE,
    degree: ALL_UNIVERSITY_FILTER_VALUE,
    language: ALL_UNIVERSITY_FILTER_VALUE,
    durationYears: ALL_UNIVERSITY_FILTER_VALUE,
    onlyActivePrograms: false,
  }
}

/** Universitet va fakultet bu yerga kirmaydi: dasturi yo'q universitet/fakultet ham o'z filtriga mos keladi */
export function hasProgramFilters(filters: UniversityFilters, feeBounds: TuitionRange): boolean {
  return (
    filters.degree !== ALL_UNIVERSITY_FILTER_VALUE ||
    filters.language !== ALL_UNIVERSITY_FILTER_VALUE ||
    filters.durationYears !== ALL_UNIVERSITY_FILTER_VALUE ||
    filters.onlyActivePrograms ||
    filters.tuitionRange[0] > feeBounds[0] ||
    filters.tuitionRange[1] < feeBounds[1]
  )
}

export function programMatchesFilters(
  program: Program,
  university: University,
  filters: UniversityFilters,
  feeBounds: TuitionRange
): boolean {
  if (filters.onlyActivePrograms && !program.isActive) return false
  if (filters.faculty !== ALL_UNIVERSITY_FILTER_VALUE && program.faculty?.name !== filters.faculty) return false
  if (filters.degree !== ALL_UNIVERSITY_FILTER_VALUE && program.degree !== filters.degree) return false
  if (
    filters.language !== ALL_UNIVERSITY_FILTER_VALUE &&
    !splitProgramLanguages(program.language).includes(filters.language)
  ) {
    return false
  }
  if (filters.durationYears !== ALL_UNIVERSITY_FILTER_VALUE && String(program.durationYears) !== filters.durationYears) {
    return false
  }

  const feeFilterActive = filters.tuitionRange[0] > feeBounds[0] || filters.tuitionRange[1] < feeBounds[1]
  if (feeFilterActive) {
    const fee = program.tuitionFee
    if (
      typeof fee !== "number" ||
      normalizeCurrencyForStorage(program.currency) !== filters.currency ||
      fee < filters.tuitionRange[0] ||
      fee > filters.tuitionRange[1]
    ) {
      return false
    }
  }

  return matchesSearch(
    filters.search,
    university.name,
    university.country,
    program.name,
    program.degree,
    program.language,
    program.faculty?.name
  )
}

export function filterUniversities(
  universities: University[],
  filters: UniversityFilters,
  feeBounds: TuitionRange
): UniversityTableRow[] {
  const programFilterActive = hasProgramFilters(filters, feeBounds)

  return universities.filter((university) => {
    if (filters.universityId !== ALL_UNIVERSITY_FILTER_VALUE && university.id !== filters.universityId) {
      return false
    }
    if (
      filters.faculty !== ALL_UNIVERSITY_FILTER_VALUE &&
      !university.faculties.some((faculty) => faculty.name === filters.faculty)
    ) {
      return false
    }

    if (!programFilterActive && matchesSearch(filters.search, university.name, university.country)) {
      return true
    }

    return university.programs.some((program) => programMatchesFilters(program, university, filters, feeBounds))
  })
}

export function buildUniversityFilterOptions(
  universities: University[],
  filters: UniversityFilters,
  feeBounds: TuitionRange
): UniversityFilterOptions {
  const programs = universities.flatMap((university) => university.programs)
  const facultyNames = [
    ...universities.flatMap((university) => university.faculties.map((faculty) => faculty.name)),
    ...programs.map((program) => program.faculty?.name ?? ""),
  ]
  const filteredUniversities = filterUniversities(universities, filters, feeBounds)
  const matchedProgramCount = filteredUniversities.reduce(
    (total, university) =>
      total +
      university.programs.filter((program) => programMatchesFilters(program, university, filters, feeBounds)).length,
    0
  )

  return {
    feeBounds,
    currencies: buildFeeCurrencies(universities),
    universities: universities.map((university) => ({ value: university.id, label: university.name })),
    faculties: buildOptions(facultyNames),
    degrees: buildOptions(programs.map((program) => program.degree)),
    languages: buildOptions(
      programs.flatMap((program) => splitProgramLanguages(program.language)),
      programLanguageLabel
    ),
    durations: buildOptions(programs.map((program) => String(program.durationYears)), formatDurationLabel),
    matchedProgramCount,
  }
}
