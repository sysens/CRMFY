/**
 * Date Utilities
 * 
 * Sana bilan ishlash uchun utility funksiyalar
 * Timezone-aware implementation
 */

import type { TaskBucket } from '../types'

/**
 * Get start of today in user's timezone
 * @param tzOffsetMinutes - Timezone offset in minutes (from server)
 */
export function startOfToday(tzOffsetMinutes?: number): Date {
  const now = new Date()
  
  if (tzOffsetMinutes !== undefined) {
    // Convert to UTC then apply user's timezone
    const utc = new Date(now.getTime() + now.getTimezoneOffset() * 60000)
    const userTime = new Date(utc.getTime() - tzOffsetMinutes * 60000)
    userTime.setHours(0, 0, 0, 0)
    return userTime
  }
  
  // Fallback to local timezone
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d
}

/**
 * Convert date to user's timezone
 * @param date - Date to convert
 * @param tzOffsetMinutes - Timezone offset in minutes
 */
export function toUserTimezone(date: Date, tzOffsetMinutes: number): Date {
  const utc = new Date(date.getTime() + date.getTimezoneOffset() * 60000)
  return new Date(utc.getTime() - tzOffsetMinutes * 60000)
}

/**
 * Convert date from user's timezone to UTC
 * @param date - Date in user's timezone
 * @param tzOffsetMinutes - Timezone offset in minutes
 */
export function fromUserTimezone(date: Date, tzOffsetMinutes: number): Date {
  const utc = new Date(date.getTime() + tzOffsetMinutes * 60000)
  return new Date(utc.getTime() - date.getTimezoneOffset() * 60000)
}

/**
 * Calculate due date based on bucket and current date
 * @param target - Target bucket
 * @param current - Current due date (optional)
 * @param tzOffsetMinutes - Timezone offset (optional)
 */
export function bucketDueAt(target: TaskBucket, current?: string, tzOffsetMinutes?: number): Date {
  const base = startOfToday(tzOffsetMinutes)
  const timeSource = current ? new Date(current) : new Date()
  const hours = Number.isNaN(timeSource.getHours()) ? 9 : timeSource.getHours()
  const minutes = Number.isNaN(timeSource.getMinutes()) ? 0 : timeSource.getMinutes()
  const result = new Date(base)
  result.setHours(hours, minutes, 0, 0)

  switch (target) {
    case 'overdue':
      result.setDate(result.getDate() - 1)
      break
    case 'today':
      break
    case 'tomorrow':
      result.setDate(result.getDate() + 1)
      break
    case 'next_week':
      result.setDate(result.getDate() + 7)
      break
    default:
      if (target.startsWith('date-')) {
        const dateStr = target.slice(5)
        const [year, month, day] = dateStr.split('-').map(Number)
        if (
          Number.isFinite(year) &&
          Number.isFinite(month) &&
          Number.isFinite(day)
        ) {
          result.setFullYear(year, month - 1, day)
          break
        }
      }

      if (target.startsWith('day-')) {
        const dayIdx = parseInt(target.split('-')[1])
        if (!isNaN(dayIdx)) {
          result.setDate(result.getDate() + dayIdx)
        }
      }
  }

  return result
}

/**
 * Format date for display
 * @param date - Date to format
 * @param locale - Locale string (default: 'uz-UZ')
 */
export function formatDate(date: Date | string, locale: string = 'uz-UZ'): string {
  const d = typeof date === 'string' ? new Date(date) : date
  return d.toLocaleDateString(locale, { 
    weekday: 'short', 
    month: 'short', 
    day: 'numeric',
    year: 'numeric'
  })
}

/**
 * Format time for display
 * @param date - Date to format
 */
export function formatTime(date: Date | string): string {
  const d = typeof date === 'string' ? new Date(date) : date
  return d.toLocaleTimeString('uz-UZ', { 
    hour: '2-digit', 
    minute: '2-digit' 
  })
}

/**
 * Check if date is today
 * @param date - Date to check
 * @param tzOffsetMinutes - Timezone offset (optional)
 */
export function isToday(date: Date | string, tzOffsetMinutes?: number): boolean {
  const d = typeof date === 'string' ? new Date(date) : date
  const today = startOfToday(tzOffsetMinutes)
  
  return d.getDate() === today.getDate() &&
         d.getMonth() === today.getMonth() &&
         d.getFullYear() === today.getFullYear()
}

/**
 * Check if date is overdue
 * @param date - Date to check
 * @param tzOffsetMinutes - Timezone offset (optional)
 */
export function isOverdue(date: Date | string, tzOffsetMinutes?: number): boolean {
  const d = typeof date === 'string' ? new Date(date) : date
  const today = startOfToday(tzOffsetMinutes)
  
  return d < today
}
