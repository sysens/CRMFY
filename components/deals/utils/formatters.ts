/**
 * Deal Detail Formatters
 * 
 * Format qilish uchun utility functions
 */

import { CENTS_TO_CURRENCY_DIVISOR, DEFAULT_CURRENCY, LOCALE_EN } from '../constants'
import { formatCurrencyValue } from '@/lib/currency'

/**
 * Format date to Uzbek locale
 * @param dateStr - ISO date string
 * @returns Formatted date string
 */
export function formatDate(dateStr: string | Date): string {
  return new Date(dateStr).toLocaleDateString(LOCALE_EN, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })
}

/**
 * Format currency value
 * @param cents - Value in cents
 * @param currency - Currency code (default: USD)
 * @returns Formatted currency string
 */
export function formatCurrency(cents: number, currency: string = DEFAULT_CURRENCY): string {
  return formatCurrencyValue(cents / CENTS_TO_CURRENCY_DIVISOR, currency || DEFAULT_CURRENCY, {
    locale: LOCALE_EN,
  })
}

/**
 * Convert cents to currency value
 * @param cents - Value in cents
 * @returns Currency value as number
 */
export function centsToValue(cents: number): number {
  return cents / CENTS_TO_CURRENCY_DIVISOR
}

/**
 * Convert currency value to cents
 * @param value - Currency value
 * @returns Value in cents
 */
export function valueToCents(value: string | number): number {
  const numValue = typeof value === 'string' ? parseFloat(value) : value
  return Math.round((numValue || 0) * CENTS_TO_CURRENCY_DIVISOR)
}

/**
 * Get initials from name
 * @param name - Full name
 * @param fallback - Fallback character
 * @returns First character uppercase
 */
export function getInitials(name: string | null, fallback: string = 'C'): string {
  return (name || fallback).substring(0, 1).toUpperCase()
}

/**
 * Get filename from URL
 * @param url - File URL
 * @returns Filename
 */
export function getFilenameFromUrl(url: string): string {
  return url.split('/').pop() || url
}
