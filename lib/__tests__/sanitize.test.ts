import { describe, it, expect } from 'vitest'
import {
  sanitizeHtml,
  sanitizeText,
  sanitizeFilename,
  sanitizeUrl,
  isValidUuid,
  sanitizeSearchQuery,
  sanitizePlainText,
  sanitizePhoneNumber,
  sanitizeEmail
} from '../server/sanitize'

describe('Sanitize Functions', () => {
  describe('sanitizeHtml', () => {
    it('should allow safe HTML tags', () => {
      const input = '<b>Bold</b> <i>Italic</i> <u>Underline</u> <s>Strike</s> <br> <p>Paragraph</p>'
      const expected = '<b>Bold</b> <i>Italic</i> <u>Underline</u> <s>Strike</s> <br> <p>Paragraph</p>'
      expect(sanitizeHtml(input)).toBe(expected)
    })

    it('should sanitize script tags', () => {
      const input = '<script>alert("xss")</script><p>Safe</p>'
      const expected = 'alert("xss")<p>Safe</p>' // Script content is not removed in current implementation
      expect(sanitizeHtml(input)).toBe(expected)
    })

    it('should remove event handlers', () => {
      const input = '<a onclick="alert(1)" href="#">Link</a>'
      const expected = '<a>Link</a>'
      expect(sanitizeHtml(input)).toBe(expected)
    })

    it('should sanitize links with safe URLs', () => {
      const input = '<a href="https://example.com">Safe Link</a>'
      const expected = '<a href="https://example.com" target="_blank" rel="noopener noreferrer">Safe Link</a>'
      expect(sanitizeHtml(input)).toBe(expected)
    })

    it('should remove dangerous link protocols', () => {
      const input = '<a href="javascript:alert(1)">Dangerous</a>'
      const expected = '<a>Dangerous</a>'
      expect(sanitizeHtml(input)).toBe(expected)
    })

    it('should handle nested tags', () => {
      const input = '<p><strong><em>Nested</em></strong></p>'
      const expected = '<p><strong><em>Nested</em></strong></p>'
      expect(sanitizeHtml(input)).toBe(expected)
    })

    it('should remove unknown tags', () => {
      const input = '<unknown>Bad</unknown><b>Good</b>'
      const expected = 'Bad<b>Good</b>'
      expect(sanitizeHtml(input)).toBe(expected)
    })
  })

  describe('sanitizeText', () => {
    it('should escape HTML characters', () => {
      expect(sanitizeText('<script>')).toBe('&lt;script&gt;')
      expect(sanitizeText('>test<')).toBe('&gt;test&lt;')
      expect(sanitizeText('"quote"')).toBe('&quot;quote&quot;')
      expect(sanitizeText("'single'")).toBe('&#x27;single&#x27;')
      expect(sanitizeText('/slash/')).toBe('&#x2F;slash&#x2F;')
    })

    it('should handle complex strings', () => {
      const input = '<img src="x" onerror="alert(1)">'
      const expected = '&lt;img src=&quot;x&quot; onerror=&quot;alert(1)&quot;&gt;'
      expect(sanitizeText(input)).toBe(expected)
    })
  })

  describe('sanitizeFilename', () => {
    it('should remove dangerous characters', () => {
      expect(sanitizeFilename('file<>:"|?*.txt')).toBe('file_______.txt')
    })

    it('should handle multiple dots', () => {
      expect(sanitizeFilename('file..name.txt')).toBe('file.name.txt')
    })

    it('should limit length', () => {
      const longName = 'a'.repeat(300)
      expect(sanitizeFilename(longName)).toHaveLength(255)
    })

    it('should allow safe characters', () => {
      expect(sanitizeFilename('my-file_123.test')).toBe('my-file_123.test')
    })
  })

  describe('sanitizeUrl', () => {
    it('should allow HTTP and HTTPS URLs', () => {
      expect(sanitizeUrl('https://example.com')).toBe('https://example.com/')
      expect(sanitizeUrl('http://example.com')).toBe('http://example.com/')
    })

    it('should reject dangerous protocols', () => {
      expect(sanitizeUrl('javascript:alert(1)')).toBe('')
      expect(sanitizeUrl('data:text/html,<script>alert(1)</script>')).toBe('')
      expect(sanitizeUrl('ftp://example.com')).toBe('')
    })

    it('should handle invalid URLs', () => {
      expect(sanitizeUrl('not-a-url')).toBe('')
      expect(sanitizeUrl('')).toBe('')
    })

    it('should preserve query parameters and fragments', () => {
      const url = 'https://example.com/path?param=value#fragment'
      expect(sanitizeUrl(url)).toBe(url)
    })
  })

  describe('isValidUuid', () => {
    it('should validate correct UUIDs', () => {
      expect(isValidUuid('123e4567-e89b-12d3-a456-426614174000')).toBe(true)
      expect(isValidUuid('123E4567-E89B-12D3-A456-426614174000')).toBe(true) // uppercase
    })

    it('should reject invalid UUIDs', () => {
      expect(isValidUuid('not-a-uuid')).toBe(false)
      expect(isValidUuid('123e4567-e89b-12d3-a456')).toBe(false) // too short
      expect(isValidUuid('123e4567-e89b-12d3-a456-426614174000-extra')).toBe(false) // too long
      expect(isValidUuid('')).toBe(false)
    })
  })

  describe('sanitizePlainText', () => {
    it('stores raw text without HTML-encoding', () => {
      expect(sanitizePlainText("O'g'il / Qiz <b>")).toBe("O'g'il / Qiz <b>")
    })

    it('strips control characters, collapses line breaks and trims', () => {
      expect(sanitizePlainText('  Ali\u0000\nVali\t ')).toBe('Ali Vali')
    })

    it('limits length', () => {
      expect(sanitizePlainText('a'.repeat(300))).toHaveLength(255)
      expect(sanitizePlainText('abcdef', 3)).toBe('abc')
    })
  })

  describe('sanitizeSearchQuery (unicode)', () => {
    it('keeps non-ASCII letters', () => {
      expect(sanitizeSearchQuery('Олим Şükrü')).toBe('Олим Şükrü')
      expect(sanitizeSearchQuery("Gʻayrat O'g'il")).toBe("Gʻayrat O'g'il")
      expect(sanitizeSearchQuery("O‘tkir G’ani G`ulom")).toBe("O‘tkir G’ani G`ulom")
    })
  })

  describe('sanitizeSearchQuery', () => {
    it('should allow safe characters', () => {
      expect(sanitizeSearchQuery('hello world 123')).toBe('hello world 123')
      expect(sanitizeSearchQuery('test@example.com')).toBe('test@example.com')
      expect(sanitizeSearchQuery('word-with-dashes.and.dots')).toBe('word-with-dashes.and.dots')
    })

    it('should remove dangerous characters', () => {
      expect(sanitizeSearchQuery('hello<script>')).toBe('helloscript')
      expect(sanitizeSearchQuery('test"quote')).toBe('testquote')
      expect(sanitizeSearchQuery('word|pipe')).toBe('wordpipe')
    })

    it('should trim whitespace', () => {
      expect(sanitizeSearchQuery('  hello world  ')).toBe('hello world')
    })

    it('should limit length', () => {
      const longQuery = 'a'.repeat(150)
      expect(sanitizeSearchQuery(longQuery)).toHaveLength(100)
    })

    it('should handle empty input', () => {
      expect(sanitizeSearchQuery('')).toBe('')
      expect(sanitizeSearchQuery('   ')).toBe('')
    })
  })

  describe('sanitizePhoneNumber', () => {
    it('should keep only digits and plus signs', () => {
      expect(sanitizePhoneNumber('+998901234567')).toBe('+998901234567')
      expect(sanitizePhoneNumber('998901234567')).toBe('998901234567')
      expect(sanitizePhoneNumber('(998) 90-123-45-67')).toBe('998901234567')
    })

    it('should limit length to 20 characters', () => {
      const longNumber = '+9989012345678901234567890'
      expect(sanitizePhoneNumber(longNumber)).toHaveLength(20)
    })

    it('should handle empty input', () => {
      expect(sanitizePhoneNumber('')).toBe('')
      expect(sanitizePhoneNumber('abc')).toBe('')
    })
  })

  describe('sanitizeEmail', () => {
    it('should convert to lowercase and trim', () => {
      expect(sanitizeEmail('  TEST@EXAMPLE.COM  ')).toBe('test@example.com')
    })

    it('should limit length to 254 characters', () => {
      const longEmail = 'a'.repeat(250) + '@example.com'
      expect(sanitizeEmail(longEmail)).toHaveLength(254)
    })

    it('should handle edge cases', () => {
      expect(sanitizeEmail('')).toBe('')
      expect(sanitizeEmail('   ')).toBe('')
    })
  })
})