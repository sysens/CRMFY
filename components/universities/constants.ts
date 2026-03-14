import { CURRENCY_SELECT_OPTIONS } from '@/lib/currency'
import { DEFAULT_PROGRAM_DEGREE_OPTIONS } from '@/lib/program-degrees'

export const DEGREE_OPTIONS: { value: string; label: string }[] = DEFAULT_PROGRAM_DEGREE_OPTIONS

export const CURRENCY_OPTIONS = CURRENCY_SELECT_OPTIONS.map((option) => option.value)

export const PROGRAM_LANGUAGE_OPTIONS = [
  'Turkish',
  'English',
  'Russian',
  'Uzbek',
  'Kazakh',
  'Arabic',
  'German',
] as const

export const DEFAULT_PROGRAM_LANGUAGE = PROGRAM_LANGUAGE_OPTIONS[0]
