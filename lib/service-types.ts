export const GENERAL_SERVICE_TYPE_KEY = 'general' as const
export const UNIVERSITY_SERVICE_TYPE_KEY = 'university' as const
export const VISA_SERVICE_TYPE_KEY = 'visa' as const

export const DEFAULT_SERVICE_TYPES = [
  {
    key: GENERAL_SERVICE_TYPE_KEY,
    name: 'Umumiy',
    isSystem: true,
  },
  {
    key: UNIVERSITY_SERVICE_TYPE_KEY,
    name: 'Universitet',
    isSystem: true,
  },
  {
    key: VISA_SERVICE_TYPE_KEY,
    name: 'Viza',
    isSystem: true,
  },
] as const
