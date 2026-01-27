/**
 * Login Page Constants
 * 
 * Barcha magic numbers va configuration values
 */

// Time constants (in milliseconds)
const ONE_SECOND_MS = 1000
const ONE_MINUTE_MS = 60 * ONE_SECOND_MS
const ONE_HOUR_MS = 60 * ONE_MINUTE_MS

// CSRF Token
export const CSRF_TOKEN_EXPIRY_MS = ONE_HOUR_MS // 1 hour
export const CSRF_PROACTIVE_REFRESH_MS = 5 * ONE_MINUTE_MS // 5 minutes before expiry
export const CSRF_CHECK_INTERVAL_MS = ONE_MINUTE_MS // check every minute

// Timing
export const SUCCESS_REDIRECT_DELAY_MS = 500 // optimal for perceived responsiveness (UX research)
export const PASSWORD_DEBOUNCE_DELAY_MS = 300 // balance between responsiveness and performance
export const MIN_LOADING_DURATION_MS = 500 // prevents flash of loading state (UX best practice)
export const REQUEST_TIMEOUT_MS = 30 * ONE_SECOND_MS // 30 seconds
export const SESSION_CHECK_TIMEOUT_MS = 5 * ONE_SECOND_MS // 5 seconds
export const SESSION_CHECK_RETRIES = 2
export const SESSION_CHECK_RETRY_DELAY_MS = ONE_SECOND_MS // 1 second

// Local Brute Force Protection
export const MAX_LOCAL_ATTEMPTS = 5
export const LOCAL_ATTEMPT_WINDOW_MS = 15 * ONE_MINUTE_MS // 900000 (15 minutes)
export const DEFAULT_RETRY_AFTER_SECONDS = 60

// Storage Keys
export const STORAGE_KEY_LOGIN_EMAIL = 'login-email'
export const STORAGE_KEY_REMEMBER_ME = 'remember-me'
export const STORAGE_KEY_LOGIN_ATTEMPTS = 'login-attempts'

// Routes
export const DEFAULT_RETURN_URL = '/dashboard'
export const ADMIN_RETURN_URL = '/administrator'
export const FORGOT_PASSWORD_URL = '/forgot-password'

// Autofill Detection
export const AUTOFILL_DETECTION_DELAY_MS = 500 // allows browser autofill to complete

// Error Auto-Dismiss (not used in code, kept for reference)
// Error dismiss timeout is hardcoded to 15000ms in useLoginSubmit for accessibility
export const ERROR_AUTO_DISMISS_TIME_MS = 15 * ONE_SECOND_MS // 15 seconds for screen readers
