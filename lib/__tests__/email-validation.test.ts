import { describe, it, expect } from 'vitest'
import { isAllowedEmailDomain, ALLOWED_DOMAINS } from '../email-validation'

describe('Email Validation', () => {
  describe('isAllowedEmailDomain', () => {
    it('should return true for allowed domains', () => {
      ALLOWED_DOMAINS.forEach(domain => {
        expect(isAllowedEmailDomain(`user@${domain}`)).toBe(true)
        expect(isAllowedEmailDomain(`user@${domain.toUpperCase()}`)).toBe(true)
      })
    })

    it('should return false for disallowed domains', () => {
      const disallowedDomains = ['yahoo.com', 'hotmail.com', 'outlook.com', 'example.com']
      disallowedDomains.forEach(domain => {
        expect(isAllowedEmailDomain(`user@${domain}`)).toBe(false)
      })
    })

    it('should return false for invalid email formats', () => {
      expect(isAllowedEmailDomain('invalid-email')).toBe(false)
      expect(isAllowedEmailDomain('@domain.com')).toBe(false)
      expect(isAllowedEmailDomain('user@')).toBe(false)
      expect(isAllowedEmailDomain('')).toBe(false)
    })

    it('should handle edge cases', () => {
      expect(isAllowedEmailDomain('user@gmail.com.extra')).toBe(false)
      expect(isAllowedEmailDomain('user@sub.gmail.com')).toBe(false)
    })
  })
})