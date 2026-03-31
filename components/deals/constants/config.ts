import {
  MAX_UPLOAD_FILE_SIZE_BYTES as SHARED_MAX_UPLOAD_FILE_SIZE_BYTES,
  MAX_UPLOAD_FILE_SIZE_MB as SHARED_MAX_UPLOAD_FILE_SIZE_MB,
  UPLOAD_FILE_INPUT_ACCEPT,
} from '@/lib/shared/upload-policy'

export const CENTS_TO_CURRENCY_DIVISOR = 100
export const CURRENCY_TO_CENTS_MULTIPLIER = 100
export const ENTITY_TYPE_DEAL = 'deal' as const
export const TAB_INFO = 'info' as const
export const TAB_NOTES = 'notes' as const
export const TAB_TIMELINE = 'timeline' as const
export const ACCEPTED_FILE_TYPES = UPLOAD_FILE_INPUT_ACCEPT
export const MAX_FILE_SIZE_MB = SHARED_MAX_UPLOAD_FILE_SIZE_MB
export const MAX_FILE_SIZE_BYTES = SHARED_MAX_UPLOAD_FILE_SIZE_BYTES
export const FETCH_TIMEOUT_MS = 30000
export const DEBOUNCE_DELAY_MS = 500
export const DEFAULT_CURRENCY = 'USD'
export const DEFAULT_CONTACT_INITIAL = 'C'
export const DEFAULT_OWNER_TEXT = 'Belgilanmagan'
export const DEFAULT_CONTACT_NAME = 'Nomsiz'
export const LOCALE_EN = 'en-US'
export const DEFAULT_STATUS_COLOR = 'hsl(var(--muted-foreground))'
export const DEFAULT_BORDER_CLASS = 'border-t-border'
export const ANIMATION_DURATION_MS = 300
