/**
 * Tasks Constants
 * 
 * Barcha magic numbers va configuration values
 */

// Timing
export const FILTER_DEBOUNCE_DELAY_MS = 300
export const NETWORK_TIMEOUT_MS = 30000

// Limits
export const DONE_TASKS_LIMIT = 200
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
