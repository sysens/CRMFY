import { describe, it, expect, vi, beforeEach } from 'vitest'
import { POST } from '../route'
import { NextRequest } from 'next/server'

// Mock dependencies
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
}))

vi.mock('@/lib/email-validation', () => ({
  isAllowedEmailDomain: vi.fn(),
}))

vi.mock('@/lib/server/password-policy', () => ({
  validatePassword: vi.fn(),
}))

vi.mock('@/lib/server/rate-limit', () => ({
  rateLimit: vi.fn(),
  getIP: vi.fn(),
}))

vi.mock('@/lib/server/audit-logger', () => ({
  AuditAction: {
    CREATE: 'CREATE',
  },
  createAuditLog: vi.fn(),
}))

import { prisma } from '@/lib/server/db'
import { hashPassword, setSessionCookie, createSession } from '@/lib/server/auth'
import { isAllowedEmailDomain } from '@/lib/email-validation'
import { validatePassword } from '@/lib/server/password-policy'
import { rateLimit, getIP } from '@/lib/server/rate-limit'
import { createAuditLog, AuditAction } from '@/lib/server/audit-logger'

// Type definitions for mocks
type MockFunction<T = unknown> = {
  (...args: unknown[]): T
  mockResolvedValue: (value: T) => MockFunction<T>
  mockRejectedValue: (value: unknown) => MockFunction<T>
  mockReturnValue: (value: T) => MockFunction<T>
  mockImplementation: (impl: (...args: unknown[]) => T) => MockFunction<T>
  mockResolvedValueOnce: (value: T) => MockFunction<T>
  mockRejectedValueOnce: (value: unknown) => MockFunction<T>
}

// Properly typed mocks
const mockPrisma = prisma as unknown as {
  user: {
    findUnique: MockFunction
    create: MockFunction
  }
  workspace: {
    create: MockFunction
  }
  workspaceMember: {
    create: MockFunction
  }
  $transaction: MockFunction
}

const mockHashPassword = hashPassword as unknown as MockFunction<string>
const mockSetSessionCookie = setSessionCookie as unknown as MockFunction
const mockCreateSession = createSession as unknown as MockFunction
const mockIsAllowedEmailDomain = isAllowedEmailDomain as unknown as MockFunction<boolean>
const mockValidatePassword = validatePassword as unknown as MockFunction<{ valid: boolean; error?: string }>
const mockRateLimit = rateLimit as unknown as MockFunction
const mockGetIP = getIP as unknown as MockFunction<string>
const mockCreateAuditLog = createAuditLog as unknown as MockFunction

describe('Register API', () => {
  let mockRequest: NextRequest

  beforeEach(() => {
    vi.clearAllMocks()

    // Create mock request with json method and headers
    mockRequest = {
      json: vi.fn(),
      headers: {
        get: vi.fn(),
      },
    } as any as NextRequest
  })

  describe('Rate Limiting', () => {
    it('should return 429 when rate limit exceeded', async () => {
      mockGetIP.mockReturnValue('127.0.0.1')
      mockRateLimit.mockResolvedValue({
        isAllowed: false,
        remaining: 0,
        reset: 1800,
        retryAfter: 1800,
      })

      const result = await POST(mockRequest)

      expect(result.status).toBe(429)
      expect(result.headers.get('Retry-After')).toBe('1800')

      const data = await result.json()
      expect(data.error).toContain('Too many registration attempts')
      expect(data.error).toContain('30 minutes')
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

      ;(mockRequest.json as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        email: 'test@example.com',
        password: 'password123',
        name: 'Test User',
      })

      mockValidatePassword.mockReturnValue({ valid: true })
      mockPrisma.user.findUnique.mockResolvedValue({ id: 'existing-user' })

      const result = await POST(mockRequest)

      expect(result.status).toBe(400)
      expect(mockRateLimit).toHaveBeenCalledWith({
        key: 'register:127.0.0.1',
        limit: 3,
        windowSeconds: 3600,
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
      ;(mockRequest.json as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        email: 'invalid-email',
        password: 'password123',
        name: 'Test User',
      })

      const result = await POST(mockRequest)

      expect(result.status).toBe(400)
      const data = await result.json()
      expect(data.error).toBe('Invalid body')
      expect(data.issues).toBeDefined()
    })

    it('should return 400 for missing required fields', async () => {
      ;(mockRequest.json as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        email: 'test@example.com',
      })

      const result = await POST(mockRequest)

      expect(result.status).toBe(400)
      const data = await result.json()
      expect(data.error).toBe('Invalid body')
      expect(data.issues).toBeDefined()
    })

    it('should return 400 when request body is invalid JSON', async () => {
      ;(mockRequest.json as unknown as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('Invalid JSON'))

      const result = await POST(mockRequest)

      expect(result.status).toBe(400)
      const data = await result.json()
      expect(data.error).toBe('Invalid body')
      expect(data.issues).toBeDefined()
    })

    it('should return 400 for name too long', async () => {
      const longName: string = 'a'.repeat(121) // Over 120 chars
      ;(mockRequest.json as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        email: 'test@example.com',
        password: 'password123',
        name: longName,
      })

      const result = await POST(mockRequest)

      expect(result.status).toBe(400)
      const data = await result.json()
      expect(data.error).toBe('Invalid body')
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
      ;(mockRequest.headers.get as any).mockReturnValue('Test Browser')
    })

    it('should return 400 when email domain is not allowed', async () => {
      ;(mockRequest.json as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        email: 'test@blocked.com',
        password: 'password123',
        name: 'Test User',
        workspaceName: 'Test Workspace',
      })

      mockIsAllowedEmailDomain.mockReturnValue(false)

      const result = await POST(mockRequest)

      expect(result.status).toBe(400)
      const data = await result.json()
      expect(data.error).toContain('gmail.com, mail.ru va duck.com emaillari qabul qilinadi')
    })

    it('should allow gmail.com domain', async () => {
      ;(mockRequest.json as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        email: 'test@gmail.com',
        password: 'password123',
        name: 'Test User',
        workspaceName: 'Test Workspace',
      })

      mockIsAllowedEmailDomain.mockReturnValue(true)
      mockPrisma.user.findUnique.mockResolvedValue(null) // User doesn't exist

      ;(mockPrisma.$transaction as any).mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) => {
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
      ;(mockRequest.headers.get as any).mockReturnValue('Test Browser')
    })

    it('should return 400 for invalid password', async () => {
      ;(mockRequest.json as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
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
    })

    it('should accept valid password', async () => {
      ;(mockRequest.json as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        email: 'test@example.com',
        password: 'StrongPassword123!',
        name: 'Test User',
        workspaceName: 'Test Workspace',
      })

      mockValidatePassword.mockReturnValue({ valid: true })
      mockPrisma.user.findUnique.mockResolvedValue(null) // User doesn't exist

      ;(mockPrisma.$transaction as any).mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) => {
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
      ;(mockRequest.headers.get as any).mockReturnValue('Test Browser')
    })

    it('should return 400 when user already exists', async () => {
      ;(mockRequest.json as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        email: 'existing@example.com',
        password: 'password123',
        name: 'Test User',
        workspaceName: 'Test Workspace',
      })

      mockPrisma.user.findUnique.mockResolvedValue({ id: 'existing-user' })

      const result = await POST(mockRequest)

      expect(result.status).toBe(400)
      const data = await result.json()
      expect(data.error).toBe('User already exists')
    })

    it('should successfully register new user and create workspace', async () => {
      ;(mockRequest.json as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        email: 'newuser@example.com',
        password: 'StrongPassword123!',
        name: 'New User',
        workspaceName: 'New Workspace',
      })

      mockPrisma.user.findUnique.mockResolvedValue(null) // User doesn't exist

      ;(mockPrisma.$transaction as any).mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) => {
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

    it('should trim whitespace from name and workspace name', async () => {
      ;(mockRequest.json as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        email: 'trim@example.com',
        password: 'password123',
        name: '  Test User  ',
        workspaceName: '  Test Workspace  ',
      })

      mockPrisma.user.findUnique.mockResolvedValue(null)

      ;(mockPrisma.$transaction as any).mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) => {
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
      ;(mockRequest.json as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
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
      expect(data.error).toBe('Internal server error')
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
      ;(mockRequest.headers.get as any).mockReturnValue('Test Browser')
    })

    it('should normalize email to lowercase and trim whitespace', async () => {
      ;(mockRequest.json as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        email: '  User@Gmail.COM  ',
        password: 'password123',
        name: 'Test User',
        workspaceName: 'Test Workspace',
      })

      mockValidatePassword.mockReturnValue({ valid: true })
      mockIsAllowedEmailDomain.mockReturnValue(true)

      mockPrisma.user.findUnique.mockResolvedValue(null)

      ;(mockPrisma.$transaction as any).mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) => {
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
      ;(mockRequest.headers.get as any).mockReturnValue('Test Browser')
    })

    it('should set trial period to 14 days', async () => {
      ;(mockRequest.json as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        email: 'trial@gmail.com',
        password: 'password123',
        name: 'Trial User',
        workspaceName: 'Trial Workspace',
      })

      ;(mockPrisma.$transaction as any).mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) => {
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

      // Check if the trial end date is approximately 14 days from now
      const diffDays = Math.abs((trialEnd.getTime() - expectedTrialEnd.getTime()) / (1000 * 60 * 60 * 24))
      expect(diffDays).toBeLessThan(0.1) // Allow 2.4 hours difference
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
      ;(mockRequest.headers.get as any).mockReturnValue('Test Browser')
    })

    it('should return user, workspace, and membership data', async () => {
      ;(mockRequest.json as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        email: 'response@example.com',
        password: 'password123',
        name: 'Response User',
        workspaceName: 'Response Workspace',
      })

      ;(mockPrisma.$transaction as any).mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) => {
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
        const mockMembership = { workspaceId: 'workspace-123', userId: 'user-123', role: 'admin' as any, branchId: null }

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
      ;(mockRequest.json as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        email: 'secure@example.com',
        password: 'password123',
        name: 'Secure User',
        workspaceName: 'Secure Workspace',
      })

      ;(mockPrisma.$transaction as any).mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) => {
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
        const mockMembership = { workspaceId: 'workspace-123', userId: 'user-123', role: 'admin' as any, branchId: null }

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