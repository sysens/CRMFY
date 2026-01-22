import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// Mock logger
vi.mock('../server/logger', () => ({
  logger: {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
  }
}))

import {
  generateCsrfToken,
  isMutatingMethod,
} from '../server/csrf'

describe('CSRF Utilities', () => {
  describe('generateCsrfToken', () => {
    it('should generate a token', () => {
      const token = generateCsrfToken()
      expect(token).toBeDefined()
      expect(typeof token).toBe('string')
    })

    it('should generate 64 character hex token', () => {
      const token = generateCsrfToken()
      expect(token.length).toBe(64)
      expect(/^[a-f0-9]+$/i.test(token)).toBe(true)
    })

    it('should generate unique tokens', () => {
      const token1 = generateCsrfToken()
      const token2 = generateCsrfToken()
      expect(token1).not.toBe(token2)
    })
  })

  describe('isMutatingMethod', () => {
    it('should return true for POST', () => {
      expect(isMutatingMethod('POST')).toBe(true)
    })

    it('should return true for PUT', () => {
      expect(isMutatingMethod('PUT')).toBe(true)
    })

    it('should return true for PATCH', () => {
      expect(isMutatingMethod('PATCH')).toBe(true)
    })

    it('should return true for DELETE', () => {
      expect(isMutatingMethod('DELETE')).toBe(true)
    })

    it('should return false for GET', () => {
      expect(isMutatingMethod('GET')).toBe(false)
    })

    it('should return false for HEAD', () => {
      expect(isMutatingMethod('HEAD')).toBe(false)
    })

    it('should return false for OPTIONS', () => {
      expect(isMutatingMethod('OPTIONS')).toBe(false)
    })

    it('should be case insensitive', () => {
      expect(isMutatingMethod('post')).toBe(true)
      expect(isMutatingMethod('Post')).toBe(true)
    })
  })
})
