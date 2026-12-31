import type {
  Program,
  ProgramGroupDraft,
  UniversityProgramDraft,
  UniversityProgramGroup,
} from './types'
import { DEFAULT_PROGRAM_LANGUAGE } from './constants'
import { parseMoneyInputToCents } from '@/lib/currency'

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

/** Nuqta va vergul saqlanadi: tashlab yuborilsa "5000.50" 500050 ga aylanadi */
export function sanitizeFeeInput(value: string, maxLength: number): string {
  return value.replace(/[^\d.,]/g, '').slice(0, maxLength)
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

function singleLanguageLabel(language: string): string {
  switch (normalizeProgramLanguageKey(language)) {
    case 'tr':
    case 'turkish':
    case 'turkce':
      return 'Turkcha'
    case 'en':
    case 'english':
      return 'Inglizcha'
    case 'ru':
    case 'russian':
      return 'Ruscha'
    case 'uz':
    case 'uzbek':
      return "O'zbekcha"
    case 'kazakh':
      return 'Qozoqcha'
    case 'arabic':
      return 'Arabcha'
    case 'de':
    case 'german':
      return 'Nemischa'
    case 'fr':
    case 'french':
      return 'Fransuzcha'
    default:
      return language.charAt(0).toUpperCase() + language.slice(1)
  }
}

/** Bazada til inglizcha saqlanadi ("English, Turkish"), ekranda o'zbekcha ko'rsatiladi */
export function programLanguageLabel(value: string): string {
  return splitProgramLanguages(value).map(singleLanguageLabel).join(', ')
}

export function sanitizeDurationInput(value: string, maxLength: number): string {
  const sanitized = value.replace(/[^\d.,]/g, '')
  const normalizedMatch = sanitized.match(/^\d*(?:[.,]\d*)?/)
  return (normalizedMatch?.[0] ?? '').slice(0, maxLength)
}

/** Bo'sh yoki 0.5-10 oralig'idan tashqari qiymat uchun null: forma xato ko'rsatadi, qiymatni o'zgartirmaydi */
export function parseDurationYears(value: string): number | null {
  const parsed = Number.parseFloat(value.trim().replace(',', '.'))
  if (!Number.isFinite(parsed) || parsed < 0.5 || parsed > 10) {
    return null
  }

  return Number(parsed.toFixed(1))
}

/**
 * Nuqta yoki verguldan keyin uch xona — minglik, oxirgi 1-2 xona — kasr. Bazada butun son saqlanadi, shuning uchun
 * kasrli, bo'sh yoki tushunarsiz qiymat uchun null: forma xato ko'rsatadi, qiymatni o'zgartirmaydi.
 */
export function parseTuitionFee(value: string): number | null {
  if (!value.trim()) {
    return null
  }

  const cents = parseMoneyInputToCents(value.replace(/[.,](?=\d{3}(?!\d))/g, ''))
  return cents === null || cents % 100 !== 0 ? null : cents / 100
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
        description: program.description?.trim() || null,
        requirements: program.requirements?.trim() || null,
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
