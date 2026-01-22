import { describe, it, expect, vi, beforeEach } from 'vitest'
import { GET } from '../route'
import { NextRequest } from 'next/server'

// Mock dependencies
vi.mock('@/lib/server/csrf', () => ({
  generateCsrfToken: vi.fn(),
  setCsrfCookie: vi.fn(),
}))

vi.mock('@/lib/server/rate-limit', () => ({
  checkRateLimit: vi.fn(),
  getIP: vi.fn(),
}))

import { generateCsrfToken, setCsrfCookie } from '@/lib/server/csrf'
import { checkRateLimit, getIP } from '@/lib/server/rate-limit'

// Properly typed mocks
const mockGenerateCsrfToken = vi.mocked(generateCsrfToken)
const mockSetCsrfCookie = vi.mocked(setCsrfCookie)
const mockCheckRateLimit = vi.mocked(checkRateLimit)
const mockGetIP = vi.mocked(getIP)

describe('CSRF API', () => {
  let mockRequest: NextRequest

  beforeEach(() => {
    vi.clearAllMocks()

    // Create mock request
    mockRequest = {} as any as NextRequest
  })

  describe('Rate Limiting', () => {
    it('should return 429 when rate limit exceeded', async () => {
      mockGetIP.mockReturnValue('127.0.0.1')
      mockCheckRateLimit.mockResolvedValue({
        isAllowed: false,
        remaining: 0,
        reset: 60,
        retryAfter: 60,
        success: false,
      })

      const result = await GET(mockRequest)

      expect(result.status).toBe(429)
      expect(result.headers.get('Retry-After')).toBe('60')

      const data = await result.json()
      expect(data.error).toBe('Too many requests')

      expect(mockCheckRateLimit).toHaveBeenCalledWith('csrf:127.0.0.1', 10, 60)
    })

    it('should allow request when within rate limit', async () => {
      mockGetIP.mockReturnValue('127.0.0.1')
      mockCheckRateLimit.mockResolvedValue({
        isAllowed: true,
        remaining: 9,
        reset: 0,
        retryAfter: 0,
        success: true,
      })

      mockGenerateCsrfToken.mockReturnValue('csrf-token-123')
      mockSetCsrfCookie.mockResolvedValue(undefined)

      const result = await GET(mockRequest)

      expect(result.status).toBe(200)
      expect(mockCheckRateLimit).toHaveBeenCalledWith('csrf:127.0.0.1', 10, 60)
      expect(mockGenerateCsrfToken).toHaveBeenCalled()
      expect(mockSetCsrfCookie).toHaveBeenCalledWith('csrf-token-123')

      const data = await result.json()
      expect(data.csrfToken).toBe('csrf-token-123')
    })
  })

  describe('CSRF Token Generation', () => {
    beforeEach(() => {
      mockGetIP.mockReturnValue('127.0.0.1')
      mockCheckRateLimit.mockResolvedValue({
        isAllowed: true,
        remaining: 9,
        reset: 0,
        retryAfter: 0,
        success: true,
      })
    })

    it('should generate and return CSRF token', async () => {
      const mockToken = 'generated-csrf-token-456'
      mockGenerateCsrfToken.mockReturnValue(mockToken)
      mockSetCsrfCookie.mockResolvedValue(undefined)

      const result = await GET(mockRequest)

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data.csrfToken).toBe(mockToken)
      expect(mockGenerateCsrfToken).toHaveBeenCalled()
      expect(mockSetCsrfCookie).toHaveBeenCalledWith(mockToken)
    })

    it('should set CSRF cookie for the generated token', async () => {
      const mockToken = 'csrf-token-789'
      mockGenerateCsrfToken.mockReturnValue(mockToken)
      mockSetCsrfCookie.mockResolvedValue(undefined)

      await GET(mockRequest)

      expect(mockSetCsrfCookie).toHaveBeenCalledWith(mockToken)
      expect(mockSetCsrfCookie).toHaveBeenCalledTimes(1)
    })
  })

  describe('Response Structure', () => {
    beforeEach(() => {
      mockGetIP.mockReturnValue('127.0.0.1')
      mockCheckRateLimit.mockResolvedValue({
        isAllowed: true,
        remaining: 9,
        reset: 0,
        retryAfter: 0,
        success: true,
      })
      mockGenerateCsrfToken.mockReturnValue('test-token')
      mockSetCsrfCookie.mockResolvedValue(undefined)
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
        isAllowed: false,
        remaining: 0,
        reset: 120,
        retryAfter: 60,
        success: false,
      })

      const result = await GET(mockRequest)

      expect(result.status).toBe(429)
      expect(result.headers.get('Retry-After')).toBe('60') // Default retry time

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
        isAllowed: true,
        remaining: 9,
        reset: 0,
        retryAfter: 0,
        success: true,
      })

      await GET(mockRequest)

      expect(mockCheckRateLimit).toHaveBeenCalledWith('csrf:192.168.1.100', 10, 60)
    })

    it('should allow 10 requests per minute per IP', async () => {
      mockGetIP.mockReturnValue('10.0.0.1')
      mockCheckRateLimit.mockResolvedValue({
        isAllowed: true,
        remaining: 9,
        reset: 0,
        retryAfter: 0,
        success: true,
      })

      await GET(mockRequest)

      expect(mockCheckRateLimit).toHaveBeenCalledWith(
        expect.stringContaining('csrf:10.0.0.1'),
        10, // 10 requests
        60  // per 60 seconds (1 minute)
      )
    })
  })
})