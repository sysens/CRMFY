import { describe, it, expect, vi } from 'vitest'

// Mock redis
vi.mock('../server/redis', () => ({
  redis: {
    get: vi.fn(),
    set: vi.fn(),
    del: vi.fn(),
  }
}))

import { rateLimiters } from '../server/rate-limit'

describe('Rate Limit Utilities', () => {
  describe('rateLimiters configuration', () => {
    it('should have login limiter', () => {
      expect(rateLimiters.login).toBeDefined()
      expect(rateLimiters.login.limit).toBe(5)
      expect(rateLimiters.login.windowSeconds).toBe(60)
    })

    it('should have register limiter', () => {
      expect(rateLimiters.register).toBeDefined()
      expect(rateLimiters.register.limit).toBe(3)
      expect(rateLimiters.register.windowSeconds).toBe(60)
    })

    it('should have forgotPassword limiter', () => {
      expect(rateLimiters.forgotPassword).toBeDefined()
      expect(rateLimiters.forgotPassword.limit).toBe(3)
      expect(rateLimiters.forgotPassword.windowSeconds).toBe(300)
    })

    it('should have api limiter', () => {
      expect(rateLimiters.api).toBeDefined()
      expect(rateLimiters.api.limit).toBe(100)
      expect(rateLimiters.api.windowSeconds).toBe(60)
    })

    it('should have search limiter', () => {
      expect(rateLimiters.search).toBeDefined()
      expect(rateLimiters.search.limit).toBe(30)
    })

    it('should have export limiter', () => {
      expect(rateLimiters.export).toBeDefined()
      expect(rateLimiters.export.limit).toBe(2)
      expect(rateLimiters.export.windowSeconds).toBe(3600)
    })

    it('should have bulk limiter', () => {
      expect(rateLimiters.bulk).toBeDefined()
      expect(rateLimiters.bulk.limit).toBe(10)
    })

    it('should have upload limiter', () => {
      expect(rateLimiters.upload).toBeDefined()
      expect(rateLimiters.upload.limit).toBe(20)
    })

    it('should have webhook limiter', () => {
      expect(rateLimiters.webhook).toBeDefined()
      expect(rateLimiters.webhook.limit).toBe(200)
    })
  })
})
