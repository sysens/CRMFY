import { CURRENCY_SELECT_OPTIONS } from '@/lib/currency'

export const DEGREE_OPTIONS: { value: string; label: string }[] = [
  { value: 'BACHELOR', label: 'Bakalavr' },
  { value: 'MASTER', label: 'Magistr' },
  { value: 'PHD', label: 'Doktorantura' },
  { value: 'ASSOCIATE', label: 'Associate' },
  { value: 'CERTIFICATE', label: 'Sertifikat' },
  { value: 'LANGUAGE_COURSE', label: 'Til kursi' },
]

export const CURRENCY_OPTIONS = CURRENCY_SELECT_OPTIONS.map((option) => option.value)
