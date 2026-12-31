import { describe, it, expect, vi, beforeEach, Mock } from 'vitest'
import { POST } from '../route'
import { NextRequest } from 'next/server'
import { Role } from '@prisma/client'

vi.mock('@/lib/server/db', () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
      create: vi.fn(),
    },
    workspace: {
      create: vi.fn(),
    },
    workspaceMember: {
      create: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}))

vi.mock('@/lib/server/auth', () => ({
  hashPassword: vi.fn(),
  setSessionCookie: vi.fn(),
  createSession: vi.fn(),
  clearRefreshCookie: vi.fn(),
  revokeRefreshTokenValue: vi.fn(),
}))

vi.mock('@/lib/server/workspace-provisioning', () => ({
  buildWorkspaceSettingsData: vi.fn(() => ({})),
  ensureIndustryDefaultPipeline: vi.fn(async () => null),
}))

vi.mock('@/lib/email-validation', () => ({
  isAllowedEmailDomain: vi.fn(),
  EMAIL_DOMAIN_NOT_ALLOWED_MESSAGE: "Bu email domeni qabul qilinmaydi.",
}))

vi.mock('@/lib/server/password-policy', () => ({
  validatePassword: vi.fn(),
}))

vi.mock('@/lib/server/rate-limit', () => ({
  rateLimit: vi.fn(),
  getIP: vi.fn(),
  resolveRateLimitOnError: vi.fn((strategy: 'allow' | 'deny' | 'memory-fallback') => strategy),
}))

vi.mock('@/lib/server/audit-logger', () => ({
  AuditAction: {
    CREATE: 'CREATE',
  },
  createAuditLog: vi.fn(),
}))

vi.mock('@/lib/server/csrf', () => ({
  validateCsrfToken: vi.fn(),
}))

vi.mock('@/lib/server/custom-roles', () => ({
  ensureWorkspaceAdminRole: vi.fn(),
}))

import { prisma } from '@/lib/server/db'
import { hashPassword, createSession, clearRefreshCookie, revokeRefreshTokenValue } from '@/lib/server/auth'
import { isAllowedEmailDomain } from '@/lib/email-validation'
import { validatePassword } from '@/lib/server/password-policy'
import { rateLimit, getIP } from '@/lib/server/rate-limit'
import { createAuditLog } from '@/lib/server/audit-logger'
import { validateCsrfToken } from '@/lib/server/csrf'
import { ensureWorkspaceAdminRole } from '@/lib/server/custom-roles'

const mockPrisma = {
  user: {
    findUnique: prisma.user.findUnique as Mock,
    create: prisma.user.create as Mock,
  },
  workspace: {
    create: (prisma.workspace as unknown as { create: Mock }).create,
  },
  workspaceMember: {
    create: prisma.workspaceMember.create as Mock,
  },
  $transaction: prisma.$transaction as Mock,
}

const mockHashPassword = hashPassword as Mock
const mockCreateSession = createSession as Mock
const mockClearRefreshCookie = clearRefreshCookie as Mock
const mockRevokeRefreshTokenValue = revokeRefreshTokenValue as Mock
const mockIsAllowedEmailDomain = isAllowedEmailDomain as Mock
const mockValidatePassword = validatePassword as Mock
const mockRateLimit = rateLimit as Mock
const mockGetIP = getIP as Mock
const mockCreateAuditLog = createAuditLog as Mock
const mockValidateCsrfToken = validateCsrfToken as Mock
const mockEnsureWorkspaceAdminRole = ensureWorkspaceAdminRole as Mock

function createMockRequest(body: Record<string, unknown>): NextRequest {
  const req = new NextRequest('http://localhost/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'Test Browser' },
  })
  return req
}

describe('Register API', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockValidateCsrfToken.mockResolvedValue({ valid: true })
    mockEnsureWorkspaceAdminRole.mockResolvedValue({ id: 'role-admin' })
  })

  describe('Rate Limiting', () => {
    it('should return 429 when rate limit exceeded', async () => {
      mockGetIP.mockReturnValue('127.0.0.1')
      mockValidatePassword.mockReturnValue({ valid: true })
      mockIsAllowedEmailDomain.mockReturnValue(true)
      mockRateLimit.mockResolvedValue({
        isAllowed: false,
        remaining: 0,
        reset: 1800,
        retryAfter: 1800,
      })

      const mockRequest = createMockRequest({
        email: 'test@example.com',
        password: 'password123',
        name: 'Test User',
      })

      const result = await POST(mockRequest)

      expect(result.status).toBe(429)
      expect(result.headers.get('Retry-After')).toBe('1800')

      const data = await result.json()
      expect(data.error).toContain("Juda ko'p urinish")
      expect(data.error).toContain('30 daqiqa')
    })

    it('should allow request when within rate limit', async () => {
      mockGetIP.mockReturnValue('127.0.0.1')
      mockRateLimit.mockResolvedValue({
        isAllowed: true,
        remaining: 2,
        reset: 0,
        retryAfter: 0,
        success: true,
      })

      const mockRequest = createMockRequest({
        email: 'test@example.com',
        password: 'password123',
        name: 'Test User',
      })

      mockValidatePassword.mockReturnValue({ valid: true })
      mockIsAllowedEmailDomain.mockReturnValue(true)
      mockPrisma.user.findUnique.mockResolvedValue({ id: 'existing-user' })

      const result = await POST(mockRequest)

      expect(result.status).toBe(400)
      expect(mockRateLimit).toHaveBeenCalledWith({
        key: 'register:127.0.0.1',
        limit: 3,
        windowSeconds: 3600,
        onError: 'deny',
      })
    })
  })

  describe('Request Validation', () => {
    beforeEach(() => {
      mockGetIP.mockReturnValue('127.0.0.1')
      mockRateLimit.mockResolvedValue({
        isAllowed: true,
        remaining: 2,
        reset: 0,
        retryAfter: 0,
        success: true,
      })
    })

    it('should return 400 for invalid email format', async () => {
      const mockRequest = createMockRequest({
        email: 'invalid-email',
        password: 'password123',
        name: 'Test User',
      })

      const result = await POST(mockRequest)

      expect(result.status).toBe(400)
      const data = await result.json()
      expect(data.error).toBe("Kiritilgan ma'lumotlar noto'g'ri")
      expect(data.issues).toBeDefined()
    })

    it('should return 400 for missing required fields', async () => {
      const mockRequest = createMockRequest({
        email: 'test@example.com',
      })

      const result = await POST(mockRequest)

      expect(result.status).toBe(400)
      const data = await result.json()
      expect(data.error).toBe("Kiritilgan ma'lumotlar noto'g'ri")
      expect(data.issues).toBeDefined()
    })

    it('should return 400 when request body is invalid JSON', async () => {
      const mockRequest = new NextRequest('http://localhost/api/auth/register', {
        method: 'POST',
        body: 'invalid json',
        headers: { 'Content-Type': 'application/json' },
      })

      const result = await POST(mockRequest)

      expect(result.status).toBe(400)
      const data = await result.json()
      expect(data.error).toBe("Kiritilgan ma'lumotlar noto'g'ri")
      expect(data.issues).toBeDefined()
    })

    it('should return 400 for name too long', async () => {
      const longName: string = 'a'.repeat(121)
      const mockRequest = createMockRequest({
        email: 'test@example.com',
        password: 'password123',
        name: longName,
      })

      const result = await POST(mockRequest)

      expect(result.status).toBe(400)
      const data = await result.json()
      expect(data.error).toBe("Ism 120 ta belgidan oshmasin")
      expect(data.issues).toBeDefined()
    })
  })

  describe('Email Validation', () => {
    beforeEach(() => {
      mockGetIP.mockReturnValue('127.0.0.1')
      mockRateLimit.mockResolvedValue({
        isAllowed: true,
        remaining: 2,
        reset: 0,
        retryAfter: 0,
        success: true,
      })
      mockValidatePassword.mockReturnValue({ valid: true })
    })

    it('should return 400 when email domain is not allowed', async () => {
      const mockRequest = createMockRequest({
        email: 'test@blocked.com',
        password: 'password123',
        name: 'Test User',
        workspaceName: 'Test Workspace',
      })

      mockIsAllowedEmailDomain.mockReturnValue(false)

      const result = await POST(mockRequest)

      expect(result.status).toBe(400)
      const data = await result.json()
      expect(data.error).toContain('email domeni qabul qilinmaydi')
    })

    it('should allow gmail.com domain', async () => {
      const mockRequest = createMockRequest({
        email: 'test@gmail.com',
        password: 'password123',
        name: 'Test User',
        workspaceName: 'Test Workspace',
      })

      mockIsAllowedEmailDomain.mockReturnValue(true)
      mockPrisma.user.findUnique.mockResolvedValue(null)

      mockPrisma.$transaction.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) => {
        const mockUser = { id: 'user-123', email: 'test@gmail.com', name: 'Test User' }
        const mockWorkspace = { id: 'workspace-123', name: 'Test Workspace' }
        const mockMembership = { id: 'membership-123', workspaceId: 'workspace-123', userId: 'user-123', role: 'admin' }

        const result = await callback({
          user: { create: vi.fn().mockResolvedValue(mockUser) },
          workspace: { create: vi.fn().mockResolvedValue(mockWorkspace) },
          workspaceMember: { create: vi.fn().mockResolvedValue(mockMembership) },
        })

        return result
      })

      mockHashPassword.mockResolvedValue('$2a$10$hashedpassword')
      mockCreateSession.mockResolvedValue({
        session: { id: 'session-123', expiresAt: new Date() },
        ipAddress: '127.0.0.1',
      })
      mockCreateAuditLog.mockResolvedValue(undefined)

      const result = await POST(mockRequest)

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data).toHaveProperty('user')
      expect(data).toHaveProperty('workspace')
      expect(data).toHaveProperty('membership')
    })
  })

  describe('Password Validation', () => {
    beforeEach(() => {
      mockGetIP.mockReturnValue('127.0.0.1')
      mockRateLimit.mockResolvedValue({
        isAllowed: true,
        remaining: 2,
        reset: 0,
        retryAfter: 0,
        success: true,
      })
      mockIsAllowedEmailDomain.mockReturnValue(true)
    })

    it('should return 400 for invalid password', async () => {
      const mockRequest = createMockRequest({
        email: 'test@example.com',
        password: 'weakpass',
        name: 'Test User',
        workspaceName: 'Test Workspace',
      })

      mockValidatePassword.mockReturnValue({
        valid: false,
        error: 'Password too weak'
      })

      const result = await POST(mockRequest)

      expect(result.status).toBe(400)
      const data = await result.json()
      expect(data.error).toBe('Password too weak')
      // Formadagi xato urinishlar limitini sarflamaydi
      expect(mockRateLimit).not.toHaveBeenCalled()
    })

    it('should accept valid password', async () => {
      const mockRequest = createMockRequest({
        email: 'test@example.com',
        password: 'StrongPassword123!',
        name: 'Test User',
        workspaceName: 'Test Workspace',
      })

      mockValidatePassword.mockReturnValue({ valid: true })
      mockPrisma.user.findUnique.mockResolvedValue(null)

      mockPrisma.$transaction.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) => {
        const mockUser = { id: 'user-123', email: 'test@example.com', name: 'Test User' }
        const mockWorkspace = { id: 'workspace-123', name: 'Test Workspace' }
        const mockMembership = { id: 'membership-123', workspaceId: 'workspace-123', userId: 'user-123', role: 'admin' }

        const result = await callback({
          user: { create: vi.fn().mockResolvedValue(mockUser) },
          workspace: { create: vi.fn().mockResolvedValue(mockWorkspace) },
          workspaceMember: { create: vi.fn().mockResolvedValue(mockMembership) },
        })

        return result
      })

      mockHashPassword.mockResolvedValue('$2a$10$hashedpassword')
      mockCreateSession.mockResolvedValue({
        session: { id: 'session-123', expiresAt: new Date() },
        ipAddress: '127.0.0.1',
      })
      mockCreateAuditLog.mockResolvedValue(undefined)

      const result = await POST(mockRequest)

      expect(result.status).toBe(200)
    })
  })

  describe('User Registration', () => {
    beforeEach(() => {
      mockGetIP.mockReturnValue('127.0.0.1')
      mockRateLimit.mockResolvedValue({
        isAllowed: true,
        remaining: 2,
        reset: 0,
        retryAfter: 0,
        success: true,
      })
      mockValidatePassword.mockReturnValue({ valid: true })
      mockIsAllowedEmailDomain.mockReturnValue(true)
    })

    it('should return 400 when user already exists', async () => {
      const mockRequest = createMockRequest({
        email: 'existing@example.com',
        password: 'password123',
        name: 'Test User',
        workspaceName: 'Test Workspace',
      })

      mockPrisma.user.findUnique.mockResolvedValue({ id: 'existing-user' })

      const result = await POST(mockRequest)

      expect(result.status).toBe(400)
      const data = await result.json()
      expect(data.error).not.toMatch(/already exists/i)
      expect(data.error).not.toContain('existing@example.com')
      expect(data.error).toContain("Ro'yxatdan o'tib bo'lmadi")
    })

    it('should successfully register new user and create workspace', async () => {
      const mockRequest = createMockRequest({
        email: 'newuser@example.com',
        password: 'StrongPassword123!',
        name: 'New User',
        workspaceName: 'New Workspace',
      })

      mockPrisma.user.findUnique.mockResolvedValue(null)

      mockPrisma.$transaction.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) => {
        const mockUser = { id: 'user-123', email: 'newuser@example.com', name: 'New User' }
        const mockWorkspace = { id: 'workspace-123', name: 'New Workspace' }
        const mockMembership = { id: 'membership-123', workspaceId: 'workspace-123', userId: 'user-123', role: 'admin' }

        const result = await callback({
          user: { create: vi.fn().mockResolvedValue(mockUser) },
          workspace: { create: vi.fn().mockResolvedValue(mockWorkspace) },
          workspaceMember: { create: vi.fn().mockResolvedValue(mockMembership) },
        })

        return result
      })

      mockHashPassword.mockResolvedValue('$2a$10$hashedpassword')
      mockCreateSession.mockResolvedValue({
        session: { id: 'session-123', expiresAt: new Date() },
        ipAddress: '127.0.0.1',
      })
      mockCreateAuditLog.mockResolvedValue(undefined)

      const result = await POST(mockRequest)

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data.user.id).toBe('user-123')
      expect(data.workspace.id).toBe('workspace-123')
      expect(data.membership.role).toBe('admin')
    })

    it('revokes stale refresh cookie after successful registration', async () => {
      const mockRequest = new NextRequest('http://localhost/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          email: 'newuser@example.com',
          password: 'StrongPassword123!',
          name: 'New User',
          workspaceName: 'New Workspace',
        }),
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'Test Browser',
          Cookie: 'rid=legacy-refresh-token',
        },
      })

      mockPrisma.user.findUnique.mockResolvedValue(null)
      mockPrisma.$transaction.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) => {
        const mockUser = { id: 'user-123', email: 'newuser@example.com', name: 'New User' }
        const mockWorkspace = { id: 'workspace-123', name: 'New Workspace' }
        const mockMembership = { id: 'membership-123', workspaceId: 'workspace-123', userId: 'user-123', role: 'admin' }

        return callback({
          user: { create: vi.fn().mockResolvedValue(mockUser) },
          workspace: { create: vi.fn().mockResolvedValue(mockWorkspace) },
          workspaceMember: { create: vi.fn().mockResolvedValue(mockMembership) },
        })
      })

      mockHashPassword.mockResolvedValue('$2a$10$hashedpassword')
      mockCreateSession.mockResolvedValue({
        session: { id: 'session-123', expiresAt: new Date() },
        ipAddress: '127.0.0.1',
      })
      mockCreateAuditLog.mockResolvedValue(undefined)

      const result = await POST(mockRequest)
      expect(result.status).toBe(200)
      expect(mockRevokeRefreshTokenValue).toHaveBeenCalledWith('legacy-refresh-token')
      expect(mockClearRefreshCookie).toHaveBeenCalled()
    })

    it('should trim whitespace from name and workspace name', async () => {
      const mockRequest = createMockRequest({
        email: 'trim@example.com',
        password: 'password123',
        name: '  Test User  ',
        workspaceName: '  Test Workspace  ',
      })

      mockPrisma.user.findUnique.mockResolvedValue(null)

      mockPrisma.$transaction.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) => {
        const mockUser = { id: 'user-123', email: 'trim@example.com', name: 'Test User' }
        const mockWorkspace = { id: 'workspace-123', name: 'Test Workspace' }
        const mockMembership = { id: 'membership-123', workspaceId: 'workspace-123', userId: 'user-123', role: 'admin' }

        const result = await callback({
          user: { create: vi.fn().mockResolvedValue(mockUser) },
          workspace: { create: vi.fn().mockResolvedValue(mockWorkspace) },
          workspaceMember: { create: vi.fn().mockResolvedValue(mockMembership) },
        })

        return result
      })

      mockHashPassword.mockResolvedValue('$2a$10$hashedpassword')
      mockCreateSession.mockResolvedValue({
        session: { id: 'session-123', expiresAt: new Date() },
        ipAddress: '127.0.0.1',
      })
      mockCreateAuditLog.mockResolvedValue(undefined)

      const result = await POST(mockRequest)

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data.user.name).toBe('Test User')
      expect(data.workspace.name).toBe('Test Workspace')
    })

    it('should handle transaction failures gracefully', async () => {
      const mockRequest = createMockRequest({
        email: 'fail@example.com',
        password: 'password123',
        name: 'Fail User',
        workspaceName: 'Fail Workspace',
      })

      mockPrisma.user.findUnique.mockResolvedValue(null)
      mockPrisma.$transaction.mockRejectedValue(new Error('Database error'))

      const result = await POST(mockRequest)

      expect(result.status).toBe(500)
      const data = await result.json()
      expect(data.error).toBe("Server xatosi. Keyinroq qayta urinib ko'ring.")
    })
  })

  describe('Email Normalization', () => {
    beforeEach(() => {
      mockGetIP.mockReturnValue('127.0.0.1')
      mockRateLimit.mockResolvedValue({
        isAllowed: true,
        remaining: 2,
        reset: 0,
        retryAfter: 0,
        success: true,
      })
      mockValidatePassword.mockReturnValue({ valid: true })
      mockIsAllowedEmailDomain.mockReturnValue(true)
    })

    it('should normalize email to lowercase and trim whitespace', async () => {
      const mockRequest = createMockRequest({
        email: '  User@Gmail.COM  ',
        password: 'password123',
        name: 'Test User',
        workspaceName: 'Test Workspace',
      })

      mockValidatePassword.mockReturnValue({ valid: true })
      mockIsAllowedEmailDomain.mockReturnValue(true)

      mockPrisma.user.findUnique.mockResolvedValue(null)

      mockPrisma.$transaction.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) => {
        const mockUser = { id: 'user-123', email: 'user@gmail.com', name: 'Test User', isAdmin: false, avatarUrl: null, createdAt: new Date() }
        const mockWorkspace = { id: 'workspace-123', name: 'Test Workspace' }
        const mockMembership = { id: 'membership-123', workspaceId: 'workspace-123', userId: 'user-123', role: 'admin' }

        const result = await callback({
          user: { create: vi.fn().mockResolvedValue(mockUser) },
          workspace: { create: vi.fn().mockResolvedValue(mockWorkspace) },
          workspaceMember: { create: vi.fn().mockResolvedValue(mockMembership) },
        })

        return result
      })

      mockHashPassword.mockResolvedValue('$2a$10$hashedpassword')
      mockCreateSession.mockResolvedValue({
        session: { id: 'session-123', expiresAt: new Date() },
        ipAddress: '127.0.0.1',
      })
      mockCreateAuditLog.mockResolvedValue(undefined)

      await POST(mockRequest)

      expect(mockPrisma.user.findUnique).toHaveBeenCalledWith({
        where: { email: 'user@gmail.com' }
      })
    })
  })

  describe('Trial Period', () => {
    beforeEach(() => {
      mockGetIP.mockReturnValue('127.0.0.1')
      mockRateLimit.mockResolvedValue({
        isAllowed: true,
        remaining: 2,
        reset: 0,
        retryAfter: 0,
        success: true,
      })
      mockValidatePassword.mockReturnValue({ valid: true })
      mockIsAllowedEmailDomain.mockReturnValue(true)
      mockPrisma.user.findUnique.mockResolvedValue(null)
      mockHashPassword.mockResolvedValue('$2a$10$hashedpassword')
      mockCreateSession.mockResolvedValue({
        session: { id: 'session-123', expiresAt: new Date() },
        ipAddress: '127.0.0.1',
      })
      mockCreateAuditLog.mockResolvedValue(undefined)
    })

    it('should set trial period to 14 days', async () => {
      const mockRequest = createMockRequest({
        email: 'trial@gmail.com',
        password: 'password123',
        name: 'Trial User',
        workspaceName: 'Trial Workspace',
      })

      mockPrisma.$transaction.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) => {
        const mockUser = { id: 'user-123', email: 'trial@gmail.com', name: 'Trial User', isAdmin: false, avatarUrl: null, createdAt: new Date() }
        const mockWorkspace = { id: 'workspace-123', name: 'Trial Workspace', trialEndsAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000) }
        const mockMembership = { id: 'membership-123', workspaceId: 'workspace-123', userId: 'user-123', role: 'admin' }

        const result = await callback({
          user: { create: vi.fn().mockResolvedValue(mockUser) },
          workspace: { create: vi.fn().mockResolvedValue(mockWorkspace) },
          workspaceMember: { create: vi.fn().mockResolvedValue(mockMembership) },
        })

        return result
      })

      const result = await POST(mockRequest)

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data.workspace).toHaveProperty('trialEndsAt')

      const trialEnd = new Date(data.workspace.trialEndsAt)
      const expectedTrialEnd = new Date()
      expectedTrialEnd.setDate(expectedTrialEnd.getDate() + 14)

      const diffDays = Math.abs((trialEnd.getTime() - expectedTrialEnd.getTime()) / (1000 * 60 * 60 * 24))
      expect(diffDays).toBeLessThan(0.1)
    })
  })

  describe('Response Structure', () => {
    beforeEach(() => {
      mockGetIP.mockReturnValue('127.0.0.1')
      mockRateLimit.mockResolvedValue({
        isAllowed: true,
        remaining: 2,
        reset: 0,
        retryAfter: 0,
        success: true,
      })
      mockValidatePassword.mockReturnValue({ valid: true })
      mockIsAllowedEmailDomain.mockReturnValue(true)
      mockPrisma.user.findUnique.mockResolvedValue(null)
      mockHashPassword.mockResolvedValue('$2a$10$hashedpassword')
      mockCreateSession.mockResolvedValue({
        session: { id: 'session-123', expiresAt: new Date() },
        ipAddress: '127.0.0.1',
      })
      mockCreateAuditLog.mockResolvedValue(undefined)
    })

    it.each([
      [{ name: '   ' }, 'Ismingizni kiriting'],
      [{ workspaceName: '   ' }, 'Kompaniya nomini kiriting'],
    ])('asks for the field that holds only spaces: %o', async (fields, message) => {
      const result = await POST(createMockRequest({ email: 'blank@example.com', password: 'password123', ...fields }))

      expect(result.status).toBe(400)
      expect((await result.json()).error).toBe(message)
    })

    it('names the workspace when no name was sent and explains a failed auto login', async () => {
      const createWorkspace = vi.fn().mockResolvedValue({ id: 'workspace-123', name: 'My Workspace' })
      mockPrisma.$transaction.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) =>
        callback({
          user: { create: vi.fn().mockResolvedValue({ id: 'user-123', email: 'blank@example.com' }) },
          workspace: { create: createWorkspace },
          workspaceMember: { create: vi.fn().mockResolvedValue({ role: Role.admin }) },
        })
      )
      mockCreateSession.mockRejectedValue(new Error('Redis down'))

      const result = await POST(
        createMockRequest({ email: 'blank@example.com', password: 'password123' })
      )

      expect(createWorkspace.mock.calls[0][0].data.name).toBe('My Workspace')
      expect(result.status).toBe(500)
      expect((await result.json()).error).toContain('Hisob yaratildi')
    })

    it('should return user, workspace, and membership data', async () => {
      const mockRequest = createMockRequest({
        email: 'response@example.com',
        password: 'password123',
        name: 'Response User',
        workspaceName: 'Response Workspace',
      })

      mockPrisma.$transaction.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) => {
        const mockUser = {
          id: 'user-123',
          email: 'response@example.com',
          name: 'Response User',
          isAdmin: false,
          avatarUrl: null,
          createdAt: new Date()
        }
        const mockWorkspace = {
          id: 'workspace-123',
          name: 'Response Workspace',
          hasBranches: false,
          autoAssignLeads: false,
          createdAt: new Date()
        }
        const mockMembership = { workspaceId: 'workspace-123', userId: 'user-123', role: Role.admin, branchId: null }

        const result = await callback({
          user: { create: vi.fn().mockResolvedValue(mockUser) },
          workspace: { create: vi.fn().mockResolvedValue(mockWorkspace) },
          workspaceMember: { create: vi.fn().mockResolvedValue(mockMembership) },
        })

        return result
      })

      const result = await POST(mockRequest)

      expect(result.status).toBe(200)
      const data = await result.json()

      expect(data).toHaveProperty('user')
      expect(data).toHaveProperty('workspace')
      expect(data).toHaveProperty('membership')

      expect(data.user).toEqual({
        id: 'user-123',
        email: 'response@example.com',
        name: 'Response User',
        isAdmin: false,
      })
    })

    it('should not include sensitive data in response', async () => {
      const mockRequest = createMockRequest({
        email: 'secure@example.com',
        password: 'password123',
        name: 'Secure User',
        workspaceName: 'Secure Workspace',
      })

      mockPrisma.$transaction.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) => {
        const mockUser = {
          id: 'user-123',
          email: 'secure@example.com',
          name: 'Secure User',
          isAdmin: false,
          passwordHash: '$2a$10$hashedpassword',
          avatarUrl: null,
          createdAt: new Date()
        }
        const mockWorkspace = {
          id: 'workspace-123',
          name: 'Secure Workspace',
          hasBranches: false,
          autoAssignLeads: false,
          createdAt: new Date()
        }
        const mockMembership = { workspaceId: 'workspace-123', userId: 'user-123', role: Role.admin, branchId: null }

        const result = await callback({
          user: { create: vi.fn().mockResolvedValue(mockUser) },
          workspace: { create: vi.fn().mockResolvedValue(mockWorkspace) },
          workspaceMember: { create: vi.fn().mockResolvedValue(mockMembership) },
        })

        return result
      })

      const result = await POST(mockRequest)

      expect(result.status).toBe(200)
      const data = await result.json()

      expect(data.user).not.toHaveProperty('passwordHash')
      expect(data.workspace).not.toHaveProperty('secretKey')
    })
  })
})
