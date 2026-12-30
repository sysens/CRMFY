/**
 * Deal Detail Validators
 * 
 * Validation functions
 */

import { z } from 'zod'
import {
  VALIDATION_TITLE_REQUIRED,
  VALIDATION_TITLE_TOO_LONG,
  VALIDATION_VALUE_NON_NEGATIVE,
  VALIDATION_STAGE_REQUIRED,
  VALIDATION_FILE_SIZE,
  VALIDATION_FILE_TYPE,
} from '../constants'
import { parseMoneyInputToCents } from './formatters'

/**
 * Deal edit form validation schema
 */
export const dealEditSchema = z.object({
  title: z.string().trim().min(1, VALIDATION_TITLE_REQUIRED).max(255, VALIDATION_TITLE_TOO_LONG),
  value: z.string().refine(
    (val) => val.trim() !== '' && parseMoneyInputToCents(val) !== null,
    { message: VALIDATION_VALUE_NON_NEGATIVE }
  ),
  stageId: z.string().min(1, VALIDATION_STAGE_REQUIRED),
})

/**
 * Validate deal edit form
 * @param data - Form data
 * @returns Validation result
 */
export function validateDealEdit(data: {
  title: string
  value: string
  stageId: string
}): { success: boolean; errors?: Record<string, string> } {
  const result = dealEditSchema.safeParse(data)
  
  if (!result.success) {
    const errors: Record<string, string> = {}
    result.error.issues.forEach((issue) => {
      if (issue.path[0]) {
        errors[issue.path[0].toString()] = issue.message
      }
    })
    return { success: false, errors }
  }
  
  return { success: true }
}

/**
 * Validate file size
 * @param file - File object
 * @param maxSizeBytes - Maximum size in bytes
 * @returns True if valid
 */
export function validateFileSize(file: File, maxSizeBytes: number): boolean {
  return file.size <= maxSizeBytes
}

/**
 * Validate file type
 * @param file - File object
 * @param acceptedTypes - Accepted MIME types
 * @returns True if valid
 */
export function validateFileType(file: File, acceptedTypes: string[]): boolean {
  return acceptedTypes.some(type => {
    if (type.startsWith('.')) {
      return file.name.toLowerCase().endsWith(type.toLowerCase())
    }
    return file.type === type
  })
}

/**
 * Get file validation error message
 * @param file - File object
 * @param maxSizeBytes - Maximum size in bytes
 * @param acceptedTypes - Accepted file types
 * @returns Error message or null
 */
export function getFileValidationError(
  file: File,
  maxSizeBytes: number,
  acceptedTypes: string[]
): string | null {
  if (!validateFileSize(file, maxSizeBytes)) {
    const maxMB = Math.round(maxSizeBytes / 1024 / 1024)
    return VALIDATION_FILE_SIZE(maxMB)
  }
  
  if (!validateFileType(file, acceptedTypes)) {
    return VALIDATION_FILE_TYPE(acceptedTypes.join(', '))
  }
  
  return null
}
