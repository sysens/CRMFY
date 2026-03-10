import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { GET } from '../route'
import { NextRequest } from 'next/server'

vi.mock('@/lib/server/csrf', () => ({
  CSRF_TOKEN_NAME: 'csrf_token',
  generateCsrfToken: vi.fn(),
  isValidCsrfTokenFormat: vi.fn(),
  setCsrfCookieOnResponse: vi.fn(),
}))

vi.mock('@/lib/server/rate-limit', () => ({
  checkRateLimit: vi.fn(),
  getIP: vi.fn(),
  getRateLimitHeaders: vi.fn(),
  resolveRateLimitOnError: vi.fn((strategy: 'allow' | 'deny' | 'memory-fallback') => strategy),
}))

import {
  generateCsrfToken,
  isValidCsrfTokenFormat,
  setCsrfCookieOnResponse,
} from '@/lib/server/csrf'
import { checkRateLimit, getIP, getRateLimitHeaders } from '@/lib/server/rate-limit'

const mockGenerateCsrfToken = vi.mocked(generateCsrfToken)
const mockIsValidCsrfTokenFormat = vi.mocked(isValidCsrfTokenFormat)
const mockSetCsrfCookieOnResponse = vi.mocked(setCsrfCookieOnResponse)
const mockCheckRateLimit = vi.mocked(checkRateLimit)
const mockGetIP = vi.mocked(getIP)
const mockGetRateLimitHeaders = vi.mocked(getRateLimitHeaders)

describe('CSRF API', () => {
  let mockRequest: NextRequest

  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('NODE_ENV', 'production')
    mockRequest = new NextRequest('http://localhost/api/auth/csrf')
    mockGetRateLimitHeaders.mockReturnValue({})
    mockIsValidCsrfTokenFormat.mockReturnValue(true)
  })

  afterAll(() => {
    vi.unstubAllEnvs()
  })

  describe('Rate Limiting', () => {
    it('should return 429 when rate limit exceeded', async () => {
      mockGetIP.mockReturnValue('127.0.0.1')
      mockCheckRateLimit.mockResolvedValue({
        allowed: false,
        remaining: 0,
        resetAt: new Date(Date.now() + 60000),
        retryAfter: 60,
      })

      const result = await GET(mockRequest)

      expect(result.status).toBe(429)

      const data = await result.json()
      expect(data.error).toBe('Too many requests')

      expect(mockCheckRateLimit).toHaveBeenCalledWith('csrf:127.0.0.1', {
        windowMs: 60 * 1000,
        maxRequests: 120,
        keyPrefix: 'ratelimit:csrf',
        onError: 'deny',
      })
    })

    it('should allow request when within rate limit', async () => {
      mockGetIP.mockReturnValue('127.0.0.1')
      mockCheckRateLimit.mockResolvedValue({
        allowed: true,
        remaining: 9,
        resetAt: new Date(Date.now() + 60000),
      })

      mockGenerateCsrfToken.mockReturnValue('csrf-token-123')
      mockSetCsrfCookieOnResponse.mockImplementation(() => {})

      const result = await GET(mockRequest)

      expect(result.status).toBe(200)
      expect(mockCheckRateLimit).toHaveBeenCalledWith('csrf:127.0.0.1', {
        windowMs: 60 * 1000,
        maxRequests: 120,
        keyPrefix: 'ratelimit:csrf',
        onError: 'deny',
      })
      expect(mockGenerateCsrfToken).toHaveBeenCalled()
      expect(mockSetCsrfCookieOnResponse).toHaveBeenCalledWith(
        expect.any(Object),
        'csrf-token-123',
        mockRequest
      )

      const data = await result.json()
      expect(data.csrfToken).toBe('csrf-token-123')
    })

    it('should reuse existing cookie token without rate limiting', async () => {
      const existingToken =
        '1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef'
      const requestWithCookie = new NextRequest('http://localhost/api/auth/csrf', {
        headers: {
          cookie: `csrf_token=${existingToken}`,
        },
      })

      const result = await GET(requestWithCookie)

      expect(result.status).toBe(200)
      expect(mockCheckRateLimit).not.toHaveBeenCalled()
      expect(mockGenerateCsrfToken).not.toHaveBeenCalled()
      expect(mockSetCsrfCookieOnResponse).not.toHaveBeenCalled()

      const data = await result.json()
      expect(data.csrfToken).toBe(existingToken)
    })
  })

  describe('CSRF Token Generation', () => {
    beforeEach(() => {
      mockGetIP.mockReturnValue('127.0.0.1')
      mockCheckRateLimit.mockResolvedValue({
        allowed: true,
        remaining: 9,
        resetAt: new Date(Date.now() + 60000),
      })
    })

    it('should generate and return CSRF token', async () => {
      const mockToken = 'generated-csrf-token-456'
      mockGenerateCsrfToken.mockReturnValue(mockToken)
      mockSetCsrfCookieOnResponse.mockImplementation(() => {})

      const result = await GET(mockRequest)

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data.csrfToken).toBe(mockToken)
      expect(mockGenerateCsrfToken).toHaveBeenCalled()
      expect(mockSetCsrfCookieOnResponse).toHaveBeenCalledWith(
        expect.any(Object),
        mockToken,
        mockRequest
      )
    })

    it('should set CSRF cookie for the generated token', async () => {
      const mockToken = 'csrf-token-789'
      mockGenerateCsrfToken.mockReturnValue(mockToken)
      mockSetCsrfCookieOnResponse.mockImplementation(() => {})

      await GET(mockRequest)

      expect(mockSetCsrfCookieOnResponse).toHaveBeenCalledWith(
        expect.any(Object),
        mockToken,
        mockRequest
      )
      expect(mockSetCsrfCookieOnResponse).toHaveBeenCalledTimes(1)
    })
  })

  describe('Response Structure', () => {
    beforeEach(() => {
      mockGetIP.mockReturnValue('127.0.0.1')
      mockCheckRateLimit.mockResolvedValue({
        allowed: true,
        remaining: 9,
        resetAt: new Date(Date.now() + 60000),
      })
      mockGenerateCsrfToken.mockReturnValue('test-token')
      mockSetCsrfCookieOnResponse.mockImplementation(() => {})
    })

    it('should return JSON response with csrfToken field', async () => {
      const result = await GET(mockRequest)

      expect(result.status).toBe(200)
      expect(result.headers.get('content-type')).toContain('application/json')

      const data = await result.json()
      expect(data).toHaveProperty('csrfToken')
      expect(typeof data.csrfToken).toBe('string')
      expect(data.csrfToken).toBe('test-token')
    })

    it('should not include error field in successful response', async () => {
      const result = await GET(mockRequest)

      const data = await result.json()
      expect(data).not.toHaveProperty('error')
    })
  })

  describe('Error Response Structure', () => {
    it('should return proper error response when rate limited', async () => {
      mockGetIP.mockReturnValue('127.0.0.1')
      mockCheckRateLimit.mockResolvedValue({
        allowed: false,
        remaining: 0,
        resetAt: new Date(Date.now() + 120000),
        retryAfter: 60,
      })

      const result = await GET(mockRequest)

      expect(result.status).toBe(429)

      const data = await result.json()
      expect(data).toHaveProperty('error')
      expect(data.error).toBe('Too many requests')
      expect(data).not.toHaveProperty('csrfToken')
    })
  })

  describe('Rate Limit Configuration', () => {
    it('should use correct rate limit key format', async () => {
      mockGetIP.mockReturnValue('192.168.1.100')
      mockCheckRateLimit.mockResolvedValue({
        allowed: true,
        remaining: 9,
        resetAt: new Date(Date.now() + 60000),
      })

      await GET(mockRequest)

      expect(mockCheckRateLimit).toHaveBeenCalledWith('csrf:192.168.1.100', {
        windowMs: 60 * 1000,
        maxRequests: 120,
        keyPrefix: 'ratelimit:csrf',
        onError: 'deny',
      })
    })

    it('should allow 120 requests per minute per IP in production', async () => {
      mockGetIP.mockReturnValue('10.0.0.1')
      mockCheckRateLimit.mockResolvedValue({
        allowed: true,
        remaining: 9,
        resetAt: new Date(Date.now() + 60000),
      })

      await GET(mockRequest)

      expect(mockCheckRateLimit).toHaveBeenCalledWith(
        expect.stringContaining('csrf:10.0.0.1'),
        expect.objectContaining({
          windowMs: 60 * 1000,
          maxRequests: 120
        })
      )
    })
  })
})
