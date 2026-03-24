import type {
  Program,
  ProgramGroupDraft,
  UniversityProgramDraft,
  UniversityProgramGroup,
} from './types'
import { DEFAULT_PROGRAM_LANGUAGE } from './constants'

function normalizeText(value: string | null | undefined): string {
  return (value ?? '').trim().replace(/\s+/g, ' ')
}

function normalizeNullableText(value: string | null | undefined): string {
  return normalizeText(value).toLocaleLowerCase()
}

function normalizeNullableNumber(value: number | null | undefined): string {
  return value === null || value === undefined ? '' : String(value)
}

function buildProgramGroupKey(program: Program): string {
  return [
    normalizeNullableText(program.name),
    normalizeNullableText(program.facultyId),
    normalizeNullableText(normalizeProgramLanguageValue(program.language)),
    program.hasDiplomaThesis ? '1' : '0',
    String(program.durationYears),
    normalizeNullableNumber(program.tuitionFee),
    normalizeNullableText(program.currency),
    normalizeNullableText(program.description),
    normalizeNullableText(program.requirements),
    program.isActive ? '1' : '0',
  ].join('|')
}

function comparePrograms(left: Program, right: Program): number {
  const byName = left.name.localeCompare(right.name, 'uz')
  if (byName !== 0) {
    return byName
  }

  return left.degree.localeCompare(right.degree, 'uz')
}

export function normalizeDegreeSelection(values: string[], fallback: string): string[] {
  const uniqueValues = Array.from(
    new Set(values.map((value) => value.trim()).filter(Boolean))
  )

  return uniqueValues.length > 0 ? uniqueValues : [fallback]
}

export function sanitizeNumericInput(value: string, maxLength: number): string {
  return value.replace(/\D/g, '').slice(0, maxLength)
}

function normalizeProgramLanguageKey(value: string): string {
  return normalizeText(value).toLocaleLowerCase()
}

export function normalizeProgramLanguageSelection(values: string[]): string[] {
  const normalizedValues = values
    .map((value) => normalizeText(value))
    .filter(Boolean)
    .reduce<string[]>((accumulator, value) => {
      const normalizedKey = normalizeProgramLanguageKey(value)
      if (accumulator.some((item) => normalizeProgramLanguageKey(item) === normalizedKey)) {
        return accumulator
      }

      accumulator.push(value)
      return accumulator
    }, [])
    .sort((left, right) => left.localeCompare(right, 'uz'))

  return normalizedValues.length > 0 ? normalizedValues : [DEFAULT_PROGRAM_LANGUAGE]
}

export function splitProgramLanguages(value: string | null | undefined): string[] {
  const normalizedValue = normalizeText(value)
  if (!normalizedValue) {
    return [DEFAULT_PROGRAM_LANGUAGE]
  }

  return normalizeProgramLanguageSelection(normalizedValue.split(/[;,/]+/))
}

export function joinProgramLanguages(values: string[]): string {
  return normalizeProgramLanguageSelection(values).join(', ')
}

export function normalizeProgramLanguageValue(value: string | null | undefined): string {
  return joinProgramLanguages(splitProgramLanguages(value))
}

export function sanitizeDurationInput(value: string, maxLength: number): string {
  const sanitized = value.replace(/[^\d.,]/g, '')
  const normalizedMatch = sanitized.match(/^\d*(?:[.,]\d*)?/)
  return (normalizedMatch?.[0] ?? '').slice(0, maxLength)
}

export function parseDurationYears(value: string): number {
  const normalizedValue = value.trim().replace(',', '.')
  const parsed = Number.parseFloat(normalizedValue)
  if (!Number.isFinite(parsed)) {
    return 4
  }

  const clampedValue = Math.min(10, Math.max(0.5, parsed))
  return Number(clampedValue.toFixed(1))
}

export function parseTuitionFee(value: string): number | null {
  const trimmedValue = value.trim()
  if (!trimmedValue) {
    return null
  }

  const parsed = Number.parseInt(trimmedValue, 10)
  if (!Number.isFinite(parsed) || parsed < 0) {
    return null
  }

  return parsed
}

export function createEmptyProgramGroup(fallbackDegreeName: string): ProgramGroupDraft {
  return {
    name: '',
    facultyValue: null,
    facultyLabel: null,
    degrees: [fallbackDegreeName],
    language: DEFAULT_PROGRAM_LANGUAGE,
    hasDiplomaThesis: false,
    durationYears: 4,
    tuitionFee: null,
    currency: 'USD',
    description: null,
    requirements: null,
    isActive: true,
  }
}

export function flattenProgramGroupsForCreate(
  programs: ProgramGroupDraft[]
): UniversityProgramDraft[] {
  return programs
    .filter((program) => normalizeText(program.name).length > 0)
    .flatMap((program) =>
      program.degrees.map((degree) => ({
        name: normalizeText(program.name),
        facultyId: null,
        facultyName: normalizeText(program.facultyLabel) || null,
        degree,
        language: normalizeProgramLanguageValue(program.language),
        hasDiplomaThesis: program.hasDiplomaThesis ?? false,
        durationYears: program.durationYears,
        tuitionFee: program.tuitionFee ?? null,
        currency: program.currency,
        description: normalizeText(program.description) || null,
        requirements: normalizeText(program.requirements) || null,
        isActive: program.isActive,
      }))
    )
}

export function groupUniversityPrograms(programs: Program[]): UniversityProgramGroup[] {
  const groups = new Map<string, UniversityProgramGroup>()

  for (const program of [...programs].sort(comparePrograms)) {
    const key = buildProgramGroupKey(program)
    const existing = groups.get(key)

    if (existing) {
      existing.degrees = normalizeDegreeSelection(
        [...existing.degrees, program.degree],
        program.degree
      )
      existing.sourcePrograms.push({ id: program.id, degree: program.degree })
      continue
    }

    groups.set(key, {
      id: program.id,
      name: program.name,
      facultyValue: program.facultyId,
      facultyLabel: program.faculty?.name ?? null,
      degrees: [program.degree],
      language: normalizeProgramLanguageValue(program.language),
      hasDiplomaThesis: program.hasDiplomaThesis ?? false,
      durationYears: program.durationYears,
      tuitionFee: program.tuitionFee ?? null,
      currency: program.currency,
      description: program.description ?? null,
      requirements: program.requirements ?? null,
      isActive: program.isActive,
      sourcePrograms: [{ id: program.id, degree: program.degree }],
    })
  }

  return Array.from(groups.values()).sort((left, right) => left.name.localeCompare(right.name, 'uz'))
}
