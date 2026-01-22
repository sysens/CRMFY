import { describe, it, expect } from 'vitest'

import {
  sanitizeHtml,
  sanitizeText,
  sanitizeFilename,
  sanitizeUrl,
  isValidUuid,
  sanitizeSearchQuery,
  sanitizePhoneNumber,
  sanitizeEmail,
} from '../server/sanitize'

describe('Sanitize Utilities', () => {
  describe('sanitizeHtml', () => {
    it('should allow safe tags', () => {
      const input = '<b>Bold</b> <i>Italic</i>'
      const result = sanitizeHtml(input)
      expect(result).toContain('<b>')
      expect(result).toContain('<i>')
    })

    it('should remove script tags', () => {
      const input = '<script>alert("xss")</script>Hello'
      const result = sanitizeHtml(input)
      expect(result).not.toContain('<script>')
      expect(result).not.toContain('</script>')
    })

    it('should remove dangerous tags', () => {
      const input = '<div onclick="alert()">Content</div>'
      const result = sanitizeHtml(input)
      expect(result).not.toContain('onclick')
    })

    it('should remove javascript: protocol', () => {
      const input = '<a href="javascript:alert()">Link</a>'
      const result = sanitizeHtml(input)
      expect(result).not.toContain('javascript:')
    })

    it('should allow safe href in anchor tags', () => {
      const input = '<a href="https://example.com">Link</a>'
      const result = sanitizeHtml(input)
      expect(result).toContain('https://example.com')
    })
  })

  describe('sanitizeText', () => {
    it('should escape HTML entities', () => {
      const input = '<script>alert("xss")</script>'
      const result = sanitizeText(input)
      expect(result).not.toContain('<')
      expect(result).not.toContain('>')
      expect(result).toContain('&lt;')
      expect(result).toContain('&gt;')
    })

    it('should escape quotes', () => {
      const input = '"Hello" \'World\''
      const result = sanitizeText(input)
      expect(result).toContain('&quot;')
      expect(result).toContain('&#x27;')
    })
  })

  describe('sanitizeFilename', () => {
    it('should remove special characters', () => {
      const input = '../../../etc/passwd'
      const result = sanitizeFilename(input)
      expect(result).not.toContain('/')
      expect(result).not.toContain('..')
    })

    it('should keep safe characters', () => {
      const input = 'my-file_name.pdf'
      const result = sanitizeFilename(input)
      expect(result).toBe('my-file_name.pdf')
    })

    it('should limit length', () => {
      const input = 'a'.repeat(300)
      const result = sanitizeFilename(input)
      expect(result.length).toBeLessThanOrEqual(255)
    })
  })

  describe('sanitizeUrl', () => {
    it('should allow https URLs', () => {
      const input = 'https://example.com/path'
      const result = sanitizeUrl(input)
      expect(result).toBe(input)
    })

    it('should allow http URLs', () => {
      const input = 'http://example.com'
      const result = sanitizeUrl(input)
      expect(result).toContain('http://example.com')
    })

    it('should reject javascript URLs', () => {
      const input = 'javascript:alert(1)'
      const result = sanitizeUrl(input)
      expect(result).toBe('')
    })

    it('should reject data URLs', () => {
      const input = 'data:text/html,<script>alert(1)</script>'
      const result = sanitizeUrl(input)
      expect(result).toBe('')
    })

    it('should return empty string for invalid URLs', () => {
      const input = 'not a url'
      const result = sanitizeUrl(input)
      expect(result).toBe('')
    })
  })

  describe('isValidUuid', () => {
    it('should validate correct UUID', () => {
      expect(isValidUuid('123e4567-e89b-12d3-a456-426614174000')).toBe(true)
    })

    it('should reject invalid UUID', () => {
      expect(isValidUuid('not-a-uuid')).toBe(false)
      expect(isValidUuid('123')).toBe(false)
      expect(isValidUuid('')).toBe(false)
    })
  })

  describe('sanitizeSearchQuery', () => {
    it('should remove special characters', () => {
      const input = 'search<script>'
      const result = sanitizeSearchQuery(input)
      expect(result).not.toContain('<')
      expect(result).not.toContain('>')
    })

    it('should limit length', () => {
      const input = 'a'.repeat(150)
      const result = sanitizeSearchQuery(input)
      expect(result.length).toBeLessThanOrEqual(100)
    })

    it('should trim whitespace', () => {
      const input = '  search  '
      const result = sanitizeSearchQuery(input)
      expect(result).toBe('search')
    })
  })

  describe('sanitizePhoneNumber', () => {
    it('should keep only digits and plus', () => {
      const input = '+1 (234) 567-8900'
      const result = sanitizePhoneNumber(input)
      expect(result).toBe('+12345678900')
    })

    it('should limit length', () => {
      const input = '1'.repeat(30)
      const result = sanitizePhoneNumber(input)
      expect(result.length).toBeLessThanOrEqual(20)
    })
  })

  describe('sanitizeEmail', () => {
    it('should lowercase email', () => {
      const input = 'USER@EXAMPLE.COM'
      const result = sanitizeEmail(input)
      expect(result).toBe('user@example.com')
    })

    it('should trim whitespace', () => {
      const input = '  user@example.com  '
      const result = sanitizeEmail(input)
      expect(result).toBe('user@example.com')
    })

    it('should limit length', () => {
      const input = 'a'.repeat(300) + '@example.com'
      const result = sanitizeEmail(input)
      expect(result.length).toBeLessThanOrEqual(254)
    })
  })
})
