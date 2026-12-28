import { afterEach, describe, it, expect } from 'vitest'
import { DISPOSABLE_EMAIL_DOMAINS, isAllowedEmailDomain } from '../email-validation'

describe('Email Validation', () => {
  afterEach(() => {
    delete process.env.EMAIL_ALLOWED_DOMAINS
    delete process.env.EMAIL_BLOCKED_DOMAINS
  })

  describe('isAllowedEmailDomain', () => {
    it('accepts public and corporate domains by default', () => {
      for (const email of ['user@gmail.com', 'user@MAIL.RU', 'ceo@acme-corp.uz', 'sales@sub.company.com.tr']) {
        expect(isAllowedEmailDomain(email)).toBe(true)
      }
    })

    it('rejects disposable domains', () => {
      DISPOSABLE_EMAIL_DOMAINS.forEach((domain) => {
        expect(isAllowedEmailDomain(`user@${domain}`)).toBe(false)
      })
    })

    it('honours EMAIL_BLOCKED_DOMAINS', () => {
      process.env.EMAIL_BLOCKED_DOMAINS = 'spam.example, junk.test'
      expect(isAllowedEmailDomain('user@spam.example')).toBe(false)
      expect(isAllowedEmailDomain('user@gmail.com')).toBe(true)
    })

    it('switches to allow-list mode when EMAIL_ALLOWED_DOMAINS is set', () => {
      process.env.EMAIL_ALLOWED_DOMAINS = 'gmail.com,mail.ru'
      expect(isAllowedEmailDomain('user@gmail.com')).toBe(true)
      expect(isAllowedEmailDomain('user@acme.com')).toBe(false)
    })

    it('should return false for invalid email formats', () => {
      expect(isAllowedEmailDomain('invalid-email')).toBe(false)
      expect(isAllowedEmailDomain('@domain.com')).toBe(false)
      expect(isAllowedEmailDomain('user@')).toBe(false)
      expect(isAllowedEmailDomain('user@localhost')).toBe(false)
      expect(isAllowedEmailDomain('')).toBe(false)
    })
  })
})
