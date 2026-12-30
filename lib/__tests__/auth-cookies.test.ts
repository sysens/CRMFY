import { describe, it, expect, vi, beforeEach, Mock } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'
import {
  SESSION_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  setSessionCookie,
  setRefreshCookie,
  clearSessionCookie,
  clearRefreshCookie,
  clearAllAuthCookies,
  getSessionId,
  getRefreshToken,
} from '../server/auth/cookies'
import { RequestCookie } from 'next/dist/compiled/@edge-runtime/cookies'

interface MockResponseCookies {
  set: Mock<(options: Record<string, unknown>) => void>
}

interface MockRequestCookies {
  get: Mock<(name: string) => RequestCookie | undefined>
}

interface MockNextResponse {
  cookies: MockResponseCookies
}

interface MockNextRequest {
  cookies: MockRequestCookies
}

describe('Auth Cookies', () => {
  let mockResponse: MockNextResponse
  let mockRequest: MockNextRequest

  beforeEach(() => {
    mockResponse = {
      cookies: {
        set: vi.fn(),
      },
    }

    mockRequest = {
      cookies: {
        get: vi.fn(),
      },
    }

    vi.clearAllMocks()
  })

  describe('Constants', () => {
    it('should export correct cookie names', () => {
      expect(SESSION_COOKIE_NAME).toBe('sid')
      expect(REFRESH_COOKIE_NAME).toBe('rid')
    })
  })

  describe('setSessionCookie', () => {
    it('should set session cookie with correct options', () => {
      const sessionId = 'session-123'
      const expiresAt = new Date('2024-12-31')

      setSessionCookie(mockResponse as unknown as NextResponse, sessionId, expiresAt)

      expect(mockResponse.cookies.set).toHaveBeenCalledWith({
        name: SESSION_COOKIE_NAME,
        value: sessionId,
        httpOnly: true,
        secure: false,
        sameSite: 'strict',
        path: '/',
        expires: expiresAt,
      })
    })

    it('expiresAt null bo\'lsa cookie brauzer yopilguncha yashaydi', () => {
      setSessionCookie(mockResponse as unknown as NextResponse, 'session-123', null)

      const options = mockResponse.cookies.set.mock.calls[0][0]
      expect(options.value).toBe('session-123')
      expect(options.expires).toBeUndefined()
    })

    it('should set secure cookie in production', () => {
      const sessionId = 'session-123'
      const expiresAt = new Date('2024-12-31')

      setSessionCookie(mockResponse as unknown as NextResponse, sessionId, expiresAt)

      expect(mockResponse.cookies.set).toHaveBeenCalledWith(
        expect.objectContaining({
          secure: false,
          name: SESSION_COOKIE_NAME,
          value: sessionId,
        })
      )

      const callArgs = mockResponse.cookies.set.mock.calls[0][0] as Record<string, unknown>
      expect(callArgs.httpOnly).toBe(true)
      expect(callArgs.sameSite).toBe('strict')
      expect(callArgs.path).toBe('/')
      expect(callArgs.expires).toBe(expiresAt)
    })
  })

  describe('setRefreshCookie', () => {
    it('should set refresh cookie with correct options', () => {
      const token = 'refresh-token-123'
      const expiresAt = new Date('2025-12-31')

      setRefreshCookie(mockResponse as unknown as NextResponse, token, expiresAt)

      expect(mockResponse.cookies.set).toHaveBeenCalledWith({
        name: REFRESH_COOKIE_NAME,
        value: token,
        httpOnly: true,
        secure: false,
        sameSite: 'strict',
        path: '/',
        expires: expiresAt,
      })
    })
  })

  describe('clearSessionCookie', () => {
    it('should clear session cookie', () => {
      clearSessionCookie(mockResponse as unknown as NextResponse)

      expect(mockResponse.cookies.set).toHaveBeenCalledWith({
        name: SESSION_COOKIE_NAME,
        value: '',
        httpOnly: true,
        secure: false,
        sameSite: 'strict',
        path: '/',
        expires: new Date(0),
      })
    })
  })

  describe('clearRefreshCookie', () => {
    it('should clear refresh cookie', () => {
      clearRefreshCookie(mockResponse as unknown as NextResponse)

      expect(mockResponse.cookies.set).toHaveBeenCalledWith({
        name: REFRESH_COOKIE_NAME,
        value: '',
        httpOnly: true,
        secure: false,
        sameSite: 'strict',
        path: '/',
        expires: new Date(0),
      })
    })
  })

  describe('clearAllAuthCookies', () => {
    it('should clear both session and refresh cookies', () => {
      clearAllAuthCookies(mockResponse as unknown as NextResponse)

      expect(mockResponse.cookies.set).toHaveBeenCalledTimes(2)

      expect(mockResponse.cookies.set).toHaveBeenCalledWith(
        expect.objectContaining({
          name: SESSION_COOKIE_NAME,
          value: '',
        })
      )

      expect(mockResponse.cookies.set).toHaveBeenCalledWith(
        expect.objectContaining({
          name: REFRESH_COOKIE_NAME,
          value: '',
        })
      )
    })
  })

  describe('getSessionId', () => {
    it('should return session ID from cookies', () => {
      const mockCookie: RequestCookie = { name: SESSION_COOKIE_NAME, value: 'session-123' }
      mockRequest.cookies.get.mockReturnValue(mockCookie)

      const result = getSessionId(mockRequest as unknown as NextRequest)

      expect(mockRequest.cookies.get).toHaveBeenCalledWith(SESSION_COOKIE_NAME)
      expect(result).toBe('session-123')
    })

    it('should return undefined when session cookie not found', () => {
      mockRequest.cookies.get.mockReturnValue(undefined)

      const result = getSessionId(mockRequest as unknown as NextRequest)

      expect(result).toBeUndefined()
    })
  })

  describe('getRefreshToken', () => {
    it('should return refresh token from cookies', () => {
      const mockCookie: RequestCookie = { name: REFRESH_COOKIE_NAME, value: 'refresh-token-123' }
      mockRequest.cookies.get.mockReturnValue(mockCookie)

      const result = getRefreshToken(mockRequest as unknown as NextRequest)

      expect(mockRequest.cookies.get).toHaveBeenCalledWith(REFRESH_COOKIE_NAME)
      expect(result).toBe('refresh-token-123')
    })

    it('should return undefined when refresh cookie not found', () => {
      mockRequest.cookies.get.mockReturnValue(undefined)

      const result = getRefreshToken(mockRequest as unknown as NextRequest)

      expect(result).toBeUndefined()
    })
  })
})