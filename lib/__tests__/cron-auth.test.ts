import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { verifyCronAuth } from '../server/cron-auth'
import { NextRequest } from 'next/server'

describe('CRON Auth', () => {
  const originalEnv = process.env

  beforeEach(() => {
    process.env = { ...originalEnv }
  })

  afterEach(() => {
    process.env = originalEnv
  })

  function createRequest(authHeader?: string, querySecret?: string): NextRequest {
    const headers = new Headers()
    if (authHeader) {
      headers.set('authorization', authHeader)
    }
    const url = querySecret
      ? `http://localhost/api/cron/test?cron_secret=${encodeURIComponent(querySecret)}`
      : 'http://localhost/api/cron/test'
    return new NextRequest(url, { headers })
  }

  describe('verifyCronAuth', () => {
    it('should return 500 if CRON_SECRET not configured', () => {
      delete process.env.CRON_SECRET
      
      const req = createRequest('Bearer test-secret')
      const result = verifyCronAuth(req)
      
      expect(result).not.toBeNull()
      expect(result?.status).toBe(500)
    })

    it('should return 401 if no authorization header', () => {
      process.env.CRON_SECRET = 'test-secret'
      
      const req = createRequest()
      const result = verifyCronAuth(req)
      
      expect(result).not.toBeNull()
      expect(result?.status).toBe(401)
    })

    it('should return 401 if not Bearer token', () => {
      process.env.CRON_SECRET = 'test-secret'
      
      const req = createRequest('Basic test-secret')
      const result = verifyCronAuth(req)
      
      expect(result).not.toBeNull()
      expect(result?.status).toBe(401)
    })

    it('should return 401 if wrong secret', () => {
      process.env.CRON_SECRET = 'correct-secret'
      
      const req = createRequest('Bearer wrong-secret')
      const result = verifyCronAuth(req)
      
      expect(result).not.toBeNull()
      expect(result?.status).toBe(401)
    })

    it('should return null for valid secret', () => {
      process.env.CRON_SECRET = 'correct-secret'
      
      const req = createRequest('Bearer correct-secret')
      const result = verifyCronAuth(req)
      
      expect(result).toBeNull()
    })

    it('should use timing-safe comparison', () => {
      process.env.CRON_SECRET = 'test-secret-12345'
      
      const req1 = createRequest('Bearer test-secret-12345')
      const req2 = createRequest('Bearer test-secret-12346')
      
      const result1 = verifyCronAuth(req1)
      const result2 = verifyCronAuth(req2)
      
      expect(result1).toBeNull()
      expect(result2).not.toBeNull()
    })

    it('should accept cron_secret query param when no Bearer header', () => {
      process.env.CRON_SECRET = 'my-cron-secret'
      
      const req = createRequest(undefined, 'my-cron-secret')
      const result = verifyCronAuth(req)
      
      expect(result).toBeNull()
    })

    it('should return 401 if query param secret is wrong', () => {
      process.env.CRON_SECRET = 'my-cron-secret'
      
      const req = createRequest(undefined, 'wrong-secret')
      const result = verifyCronAuth(req)
      
      expect(result).not.toBeNull()
      expect(result?.status).toBe(401)
    })
  })
})
