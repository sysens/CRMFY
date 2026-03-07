import type {
  Program,
  ProgramGroupDraft,
  UniversityProgramDraft,
  UniversityProgramGroup,
} from './types'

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
    normalizeNullableText(program.language),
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

export function parseDurationYears(value: string): number {
  const parsed = Number.parseInt(value, 10)
  if (!Number.isFinite(parsed)) {
    return 4
  }

  return Math.min(10, Math.max(1, parsed))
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
    language: 'Turkish',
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
        language: normalizeText(program.language) || 'Turkish',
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
      language: program.language,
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
