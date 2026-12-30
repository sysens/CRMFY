import { describe, it, expect, vi, beforeEach } from 'vitest'
import { POST } from '../route'
import { NextRequest } from 'next/server'
import { Role } from '@prisma/client'

vi.mock('@/lib/server/auth', () => ({
  clearSessionCookie: vi.fn(),
  clearRefreshCookie: vi.fn(),
  deleteSession: vi.fn(),
  getSessionId: vi.fn(),
  getRefreshToken: vi.fn(),
  getAuth: vi.fn(),
  revokeRefreshTokenValue: vi.fn(),
}))

vi.mock('@/lib/server/logger', () => ({
  logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() },
}))

vi.mock('@/lib/server/audit-logger', () => ({
  AuditAction: {
    LOGOUT: 'LOGOUT',
  },
  createAuditLog: vi.fn(),
}))

vi.mock('@/lib/server/csrf', () => ({
  clearCsrfToken: vi.fn(),
  validateCsrfToken: vi.fn(),
}))

import {
  clearSessionCookie,
  clearRefreshCookie,
  deleteSession,
  getSessionId,
  getRefreshToken,
  getAuth,
  revokeRefreshTokenValue,
} from '@/lib/server/auth'
import { createAuditLog, AuditAction } from '@/lib/server/audit-logger'
import { clearCsrfToken, validateCsrfToken } from '@/lib/server/csrf'

const mockGetAuth = vi.mocked(getAuth)
const mockGetSessionId = vi.mocked(getSessionId)
const mockDeleteSession = vi.mocked(deleteSession)
const mockClearSessionCookie = vi.mocked(clearSessionCookie)
const mockClearRefreshCookie = vi.mocked(clearRefreshCookie)
const mockCreateAuditLog = vi.mocked(createAuditLog)
const mockClearCsrfToken = vi.mocked(clearCsrfToken)
const mockValidateCsrfToken = vi.mocked(validateCsrfToken)

describe('Logout API', () => {
  let mockRequest: NextRequest

  beforeEach(() => {
    vi.clearAllMocks()
    mockRequest = new NextRequest('http://localhost/api/auth/logout', { method: 'POST' })
    mockValidateCsrfToken.mockResolvedValue({ valid: true })
  })

  describe('Session Handling', () => {
    it('should delete session when sessionId exists', async () => {
      mockGetAuth.mockResolvedValue(null)
      mockGetSessionId.mockReturnValue('session-123')
      mockDeleteSession.mockResolvedValue(undefined)
      mockClearCsrfToken.mockResolvedValue(undefined)

      const result = await POST(mockRequest)

      expect(result.status).toBe(200)
      expect(mockGetSessionId).toHaveBeenCalledWith(mockRequest)
      expect(mockDeleteSession).toHaveBeenCalledWith('session-123')
    })

    it('should not attempt to delete session when sessionId is null', async () => {
      mockGetAuth.mockResolvedValue(null)
      mockGetSessionId.mockReturnValue(undefined)
      mockClearCsrfToken.mockResolvedValue(undefined)

      const result = await POST(mockRequest)

      expect(result.status).toBe(200)
      expect(mockGetSessionId).toHaveBeenCalledWith(mockRequest)
      expect(mockDeleteSession).not.toHaveBeenCalled()
    })

    it('should not attempt to delete session when sessionId is undefined', async () => {
      mockGetAuth.mockResolvedValue(null)
      mockGetSessionId.mockReturnValue(undefined)
      mockClearCsrfToken.mockResolvedValue(undefined)

      const result = await POST(mockRequest)

      expect(result.status).toBe(200)
      expect(mockGetSessionId).toHaveBeenCalledWith(mockRequest)
      expect(mockDeleteSession).not.toHaveBeenCalled()
    })
  })

  it('still signs out when the session lookup fails', async () => {
    mockGetAuth.mockRejectedValueOnce(new Error("Can't reach database server"))
    mockGetSessionId.mockReturnValue('session-123')

    const result = await POST(mockRequest)

    expect(result.status).toBe(200)
    expect(mockDeleteSession).toHaveBeenCalledWith('session-123')
    expect(mockClearSessionCookie).toHaveBeenCalled()
  })

  describe('Audit Logging', () => {
    beforeEach(() => {
      mockClearCsrfToken.mockResolvedValue(undefined)
      mockGetSessionId.mockReturnValue(undefined)
    })

    it('should create audit log when user is authenticated', async () => {
      const mockAuth = {
        session: { id: 'session-123', userId: 'user-123', workspaceId: 'workspace-456', ipAddress: '127.0.0.1', userAgent: 'test', expiresAt: new Date() },
        user: { id: 'user-123', email: 'user@example.com', name: 'User', avatarUrl: null, isAdmin: false, createdAt: new Date() },
        workspace: { id: 'workspace-456', name: 'Workspace', hasBranches: false, structureMode: 'FLAT', autoAssignLeads: false, createdAt: new Date() },
        membership: { workspaceId: 'workspace-456', userId: 'user-123', role: Role.admin, branchId: null },
      }
      mockGetAuth.mockResolvedValue(mockAuth)
      mockCreateAuditLog.mockResolvedValue(null)

      const result = await POST(mockRequest)

      expect(result.status).toBe(200)
      expect(mockGetAuth).toHaveBeenCalledWith(mockRequest)
      expect(mockCreateAuditLog).toHaveBeenCalledWith({
        action: AuditAction.LOGOUT,
        entityType: 'auth',
        entityId: 'user-123',
        userId: 'user-123',
        workspaceId: 'workspace-456',
      })
    })

    it('should create audit log with empty workspaceId when workspace is null', async () => {
      const mockAuth = {
        session: { id: 'session-789', userId: 'user-789', workspaceId: null, ipAddress: '127.0.0.1', userAgent: 'test', expiresAt: new Date() },
        user: { id: 'user-789', email: 'user789@example.com', name: 'User 789', avatarUrl: null, isAdmin: false, createdAt: new Date() },
        workspace: null,
        membership: null,
      }
      mockGetAuth.mockResolvedValue(mockAuth)
      mockCreateAuditLog.mockResolvedValue(null)

      const result = await POST(mockRequest)

      expect(result.status).toBe(200)
      expect(mockCreateAuditLog).toHaveBeenCalledWith({
        action: AuditAction.LOGOUT,
        entityType: 'auth',
        entityId: 'user-789',
        userId: 'user-789',
        workspaceId: '',
      })
    })

    it('should not create audit log when user is not authenticated', async () => {
      mockGetAuth.mockResolvedValue(null)

      const result = await POST(mockRequest)

      expect(result.status).toBe(200)
      expect(mockGetAuth).toHaveBeenCalledWith(mockRequest)
      expect(mockCreateAuditLog).not.toHaveBeenCalled()
    })
  })

  describe('Cookie Clearing', () => {
    beforeEach(() => {
      mockGetAuth.mockResolvedValue(null)
      mockGetSessionId.mockReturnValue(undefined)
      mockClearCsrfToken.mockResolvedValue(undefined)
    })

    it('should clear session cookie', async () => {
      const result = await POST(mockRequest)

      expect(result.status).toBe(200)
      expect(mockClearSessionCookie).toHaveBeenCalledWith(result, mockRequest)
    })

    it('should clear refresh cookie', async () => {
      const result = await POST(mockRequest)

      expect(result.status).toBe(200)
      expect(mockClearRefreshCookie).toHaveBeenCalledWith(result, mockRequest)
    })

    it('should clear CSRF token', async () => {
      const result = await POST(mockRequest)

      expect(result.status).toBe(200)
      expect(mockClearCsrfToken).toHaveBeenCalled()
    })
  })

  describe('Response Structure', () => {
    beforeEach(() => {
      mockGetAuth.mockResolvedValue(null)
      mockGetSessionId.mockReturnValue(undefined)
      mockClearCsrfToken.mockResolvedValue(undefined)
    })

    it('should return successful response with ok: true', async () => {
      const result = await POST(mockRequest)

      expect(result.status).toBe(200)
      expect(result.headers.get('content-type')).toContain('application/json')

      const data = await result.json()
      expect(data).toEqual({ ok: true })
    })

    it('should set multiple Set-Cookie headers for clearing cookies', async () => {
      const result = await POST(mockRequest)

      expect(result.status).toBe(200)
      expect(clearSessionCookie).toHaveBeenCalledTimes(1)
      expect(clearRefreshCookie).toHaveBeenCalledTimes(1)
      expect(clearCsrfToken).toHaveBeenCalledTimes(1)
    })
  })

  describe('Error Handling', () => {
    it('should handle audit log errors gracefully', async () => {
      const mockAuth = {
        session: { id: 'session-123', userId: 'user-123', workspaceId: 'workspace-456', ipAddress: '127.0.0.1', userAgent: 'test', expiresAt: new Date() },
        user: { id: 'user-123', email: 'user@example.com', name: 'User', avatarUrl: null, isAdmin: false, createdAt: new Date() },
        workspace: { id: 'workspace-456', name: 'Workspace', hasBranches: false, structureMode: 'FLAT', autoAssignLeads: false, createdAt: new Date() },
        membership: { workspaceId: 'workspace-456', userId: 'user-123', role: Role.admin, branchId: null },
      }
      mockGetAuth.mockResolvedValue(mockAuth)
      mockGetSessionId.mockReturnValue(undefined)
      mockCreateAuditLog.mockRejectedValue(new Error('Audit log failed'))
      mockClearCsrfToken.mockResolvedValue(undefined)

      const result = await POST(mockRequest)

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data).toEqual({ ok: true })
    })

    it('should handle session deletion errors gracefully', async () => {
      mockGetAuth.mockResolvedValue(null)
      mockGetSessionId.mockReturnValue('session-123')
      mockDeleteSession.mockRejectedValue(new Error('Session deletion failed'))
      mockClearCsrfToken.mockResolvedValue(undefined)

      const result = await POST(mockRequest)

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data).toEqual({ ok: true })
    })

    it('should handle CSRF clearing errors gracefully', async () => {
      mockGetAuth.mockResolvedValue(null)
      mockGetSessionId.mockReturnValue(undefined)
      mockClearCsrfToken.mockRejectedValue(new Error('CSRF clear failed'))

      const result = await POST(mockRequest)

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data).toEqual({ ok: true })
    })
  })

  describe('Integration Scenarios', () => {
    it('should handle complete logout flow with authenticated user and session', async () => {
      const mockAuth = {
        session: { id: 'session-123', userId: 'user-123', workspaceId: 'workspace-456', ipAddress: '127.0.0.1', userAgent: 'test', expiresAt: new Date() },
        user: { id: 'user-123', email: 'user@example.com', name: 'User', avatarUrl: null, isAdmin: false, createdAt: new Date() },
        workspace: { id: 'workspace-456', name: 'Workspace', hasBranches: false, structureMode: 'FLAT', autoAssignLeads: false, createdAt: new Date() },
        membership: { workspaceId: 'workspace-456', userId: 'user-123', role: Role.admin, branchId: null },
      }

      mockGetAuth.mockResolvedValue(mockAuth)
      mockGetSessionId.mockReturnValue('session-123')
      mockDeleteSession.mockResolvedValue(undefined)
      mockCreateAuditLog.mockResolvedValue(null)
      mockClearCsrfToken.mockResolvedValue(undefined)

      const result = await POST(mockRequest)

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data).toEqual({ ok: true })

      expect(mockDeleteSession).toHaveBeenCalledWith('session-123')
      expect(mockCreateAuditLog).toHaveBeenCalledWith({
        action: AuditAction.LOGOUT,
        entityType: 'auth',
        entityId: 'user-123',
        userId: 'user-123',
        workspaceId: 'workspace-456',
      })
      expect(mockClearCsrfToken).toHaveBeenCalled()
      expect(mockClearSessionCookie).toHaveBeenCalledWith(result, mockRequest)
      expect(mockClearRefreshCookie).toHaveBeenCalledWith(result, mockRequest)
    })

    it('should handle logout with no session or authentication', async () => {
      mockGetAuth.mockResolvedValue(null)
      mockGetSessionId.mockReturnValue(undefined)
      mockClearCsrfToken.mockResolvedValue(undefined)

      const result = await POST(mockRequest)

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data).toEqual({ ok: true })

      expect(mockDeleteSession).not.toHaveBeenCalled()
      expect(mockCreateAuditLog).not.toHaveBeenCalled()
      expect(mockClearCsrfToken).toHaveBeenCalled()
      expect(mockClearSessionCookie).toHaveBeenCalledWith(result, mockRequest)
      expect(mockClearRefreshCookie).toHaveBeenCalledWith(result, mockRequest)
    })
  })
  describe('Refresh token revocation', () => {
    beforeEach(() => {
      mockClearCsrfToken.mockResolvedValue(undefined)
    })

    it('revokes the refresh token from the rid cookie', async () => {
      mockGetAuth.mockResolvedValue(null)
      mockGetSessionId.mockReturnValue('session-123')
      vi.mocked(getRefreshToken).mockReturnValue('raw-refresh-token')
      vi.mocked(revokeRefreshTokenValue).mockResolvedValue(undefined)

      const result = await POST(mockRequest)

      expect(result.status).toBe(200)
      expect(revokeRefreshTokenValue).toHaveBeenCalledWith('raw-refresh-token')
    })

    it('does not call revoke when there is no refresh cookie', async () => {
      mockGetAuth.mockResolvedValue(null)
      mockGetSessionId.mockReturnValue(undefined)
      vi.mocked(getRefreshToken).mockReturnValue(undefined)

      await POST(mockRequest)

      expect(revokeRefreshTokenValue).not.toHaveBeenCalled()
    })

    it('still succeeds when refresh token revocation fails', async () => {
      mockGetAuth.mockResolvedValue(null)
      mockGetSessionId.mockReturnValue(undefined)
      vi.mocked(getRefreshToken).mockReturnValue('raw-refresh-token')
      vi.mocked(revokeRefreshTokenValue).mockRejectedValue(new Error('redis down'))

      const result = await POST(mockRequest)

      expect(result.status).toBe(200)
      expect(mockClearRefreshCookie).toHaveBeenCalled()
    })

    it('also deletes a session that getAuth rotated or minted during logout', async () => {
      mockGetAuth.mockResolvedValue({
        session: { id: 'rotated-session', userId: 'user-1', workspaceId: null, ipAddress: '127.0.0.1', userAgent: 'test', expiresAt: new Date() },
        user: { id: 'user-1', email: 'u@example.com', name: null, avatarUrl: null, isAdmin: false, createdAt: new Date() },
        workspace: null,
        membership: null,
      })
      mockGetSessionId.mockReturnValue('cookie-session')
      vi.mocked(getRefreshToken).mockReturnValue(undefined)
      mockDeleteSession.mockResolvedValue(undefined)

      await POST(mockRequest)

      expect(mockDeleteSession).toHaveBeenCalledWith('cookie-session')
      expect(mockDeleteSession).toHaveBeenCalledWith('rotated-session')
    })
  })
})
