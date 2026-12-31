/**
 * Tasks Constants
 * 
 * Barcha magic numbers va configuration values
 */

// Timing
export const FILTER_DEBOUNCE_DELAY_MS = 300
export const NETWORK_TIMEOUT_MS = 30000
/** Boshqa xodim o'zgartirgan vazifalar ochiq turgan taxtada shu oraliqda ko'rinadi */
export const BOARD_REFRESH_MS = 60_000

// Limits
export const DONE_TASKS_LIMIT = 50
export const COLUMN_PAGE_SIZE = 200
/** /api/tasks bir so'rovda ko'pi bilan shuncha vazifa beradi */
export const RANGE_PAGE_SIZE = 500
/** shortcut: hafta/oy/custom oraliqda ko'pi bilan 5 sahifa, ortig'i kerak bo'lsa har kun alohida yuklansin */
export const RANGE_MAX_PAGES = 5
export const VIRTUAL_SCROLL_OVERSCAN = 5

// UI Dimensions
export const DONE_LIST_HEIGHT_PX = 400
export const TASK_ROW_ESTIMATE_HEIGHT_PX = 60

// Keyboard Shortcuts
export const KEYBOARD_SHORTCUTS = {
  NEW_TASK: 'n',
  SEARCH: 'f',
  TOGGLE_DONE: 'd',
  CANCEL: 'Escape',
} as const

// Task Types
export const TASK_TYPE_LABELS: Record<string, string> = {
  call: 'Qo\'ng\'iroq',
  meet: 'Uchrashuv',
  email: 'Email',
  message: 'Xabar',
} as const
