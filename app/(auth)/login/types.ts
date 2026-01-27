/**
 * Login Page Types
 * 
 * Login sahifasi uchun type definitions
 */

// Re-export PasswordStrength types from lib
export type { PasswordStrength, PasswordStrengthResult } from '@/lib/client/password-strength'

/**
 * Login form data structure
 * @property {string} email - User email address
 * @property {string} password - User password
 * @property {boolean} rememberMe - Remember user preference
 */
export interface LoginFormData {
  email: string
  password: string
  rememberMe: boolean
}

/**
 * Login form field errors
 * @property {string} [email] - Email field error message
 * @property {string} [password] - Password field error message
 */
export interface LoginFormErrors {
  email?: string
  password?: string
}

/**
 * Email validation result
 * @property {boolean} valid - Whether email is valid
 * @property {string} [message] - Validation error message
 */
export interface EmailValidation {
  valid: boolean
  message?: string
}

/**
 * Login action result from server
 * @property {boolean} [success] - Whether login was successful
 * @property {string} [error] - Error message if login failed
 * @property {number} [retryAfter] - Seconds to wait before retry
 * @property {boolean} [isAdmin] - Whether user is admin
 */
export interface LoginActionResult {
  success?: boolean
  error?: string
  retryAfter?: number
  isAdmin?: boolean
}

/**
 * CSRF token fetch result
 * @property {string | null} token - CSRF token or null if failed
 * @property {string} [error] - Error message if fetch failed
 */
export interface CsrfTokenResult {
  token: string | null
  error?: string
}
