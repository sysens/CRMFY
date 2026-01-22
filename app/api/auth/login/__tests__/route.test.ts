import { describe, it, expect, vi, beforeEach } from 'vitest'
import { POST } from '../route'
import { NextRequest } from 'next/server'

// Mock dependencies with proper typing
vi.mock('@/lib/server/db', () => ({
  prisma: {
    user: {
      findUnique: vi.fn() as any,
    },
    workspaceMember: {
      findMany: vi.fn() as any,
    },
  },
}))

vi.mock('@/lib/server/auth', () => ({
  createSession: vi.fn() as any,
  setSessionCookie: vi.fn() as any,
  verifyPassword: vi.fn() as any,
  createRefreshToken: vi.fn() as any,
  setRefreshCookie: vi.fn() as any,
}))

vi.mock('@/lib/server/rate-limit', () => ({
  rateLimit: vi.fn() as any,
  getIP: vi.fn() as any,
}))

vi.mock('@/lib/server/logger', () => ({
  logger: {
    info: vi.fn() as any,
    error: vi.fn() as any,
  },
}))

vi.mock('@/lib/server/csrf', () => ({
  generateCsrfToken: vi.fn() as any,
  setCsrfCookieOnResponse: vi.fn() as any,
}))

import { prisma } from '@/lib/server/db'
import {
  createSession,
  setSessionCookie,
  verifyPassword,
  createRefreshToken,
  setRefreshCookie
} from '@/lib/server/auth'
import { rateLimit, getIP } from '@/lib/server/rate-limit'
import { logger } from '@/lib/server/logger'
import { generateCsrfToken, setCsrfCookieOnResponse } from '@/lib/server/csrf'

// Type definitions for mocks using ReturnType
type MockedPrisma = {
  user: {
    findUnique: ReturnType<typeof vi.fn>
  }
  workspaceMember: {
    findMany: ReturnType<typeof vi.fn>
  }
  $transaction: ReturnType<typeof vi.fn>
}

type MockedAuth = {
  createSession: ReturnType<typeof vi.fn>
  setSessionCookie: ReturnType<typeof vi.fn>
  verifyPassword: ReturnType<typeof vi.fn>
  createRefreshToken: ReturnType<typeof vi.fn>
  setRefreshCookie: ReturnType<typeof vi.fn>
}

type MockedRateLimit = {
  rateLimit: ReturnType<typeof vi.fn>
  getIP: ReturnType<typeof vi.fn>
}

type MockedLogger = {
  logger: {
    info: ReturnType<typeof vi.fn>
    error: ReturnType<typeof vi.fn>
  }
}

type MockedCsrf = {
  generateCsrfToken: ReturnType<typeof vi.fn>
  setCsrfCookieOnResponse: ReturnType<typeof vi.fn>
}

// Properly typed mocks
const mockPrisma = prisma as unknown as MockedPrisma
const mockCreateSession = createSession as unknown as ReturnType<typeof vi.fn>
const mockSetSessionCookie = setSessionCookie as unknown as ReturnType<typeof vi.fn>
const mockVerifyPassword = verifyPassword as unknown as ReturnType<typeof vi.fn>
const mockCreateRefreshToken = createRefreshToken as unknown as ReturnType<typeof vi.fn>
const mockSetRefreshCookie = setRefreshCookie as unknown as ReturnType<typeof vi.fn>
const mockRateLimit = rateLimit as unknown as ReturnType<typeof vi.fn>
const mockGetIP = getIP as unknown as ReturnType<typeof vi.fn>
const mockLogger = logger as unknown as MockedLogger['logger']
const mockGenerateCsrfToken = generateCsrfToken as unknown as ReturnType<typeof vi.fn>
const mockSetCsrfCookieOnResponse = setCsrfCookieOnResponse as unknown as ReturnType<typeof vi.fn>

describe('Login API', () => {
  let mockRequest: NextRequest

  beforeEach(() => {
    vi.clearAllMocks()

    // Create mock request
    mockRequest = {
      json: vi.fn(),
    } as any as NextRequest
  })

  describe('Rate Limiting', () => {
    it('should return 429 when rate limit exceeded', async () => {
      mockGetIP.mockReturnValue('127.0.0.1')
      mockRateLimit.mockResolvedValue({
        isAllowed: false,
        remaining: 0,
        retryAfter: 300,
        reset: 300,
      })

      const result = await POST(mockRequest)

      expect(result.status).toBe(429)
      const data = await result.json()
      expect(data.error).toContain('Too many login attempts')
      expect(data.error).toContain('300 seconds')
    })

    it('should allow request when within rate limit', async () => {
      mockGetIP.mockReturnValue('127.0.0.1')
      mockRateLimit.mockResolvedValue({
        isAllowed: true,
        remaining: 0,
        retryAfter: 300,
        reset: 300,
      })

      ;(mockRequest.json as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        email: 'test@example.com',
        password: 'password123',
      })

      mockPrisma.user.findUnique.mockResolvedValue(null) // User not found

      const result = await POST(mockRequest)

      expect(result.status).toBe(401)
      expect(mockRateLimit).toHaveBeenCalledWith({
        key: 'login:127.0.0.1',
        limit: 5,
        windowSeconds: 900,
      })
    })
  })

  describe('Request Validation', () => {
    beforeEach(() => {
      mockGetIP.mockReturnValue('127.0.0.1')
      mockRateLimit.mockResolvedValue({ isAllowed: true, remaining: 0, retryAfter: 0, reset: 0 })
    })

    it('should return 400 for invalid email format', async () => {
      ;(mockRequest.json as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        email: 'invalid-email',
        password: 'password123',
      })

      const result = await POST(mockRequest)

      expect(result.status).toBe(400)
      const data = await result.json()
      expect(data.error).toBe('Invalid body')
      expect(data.issues).toBeDefined()
    })

    it('should return 400 for missing password', async () => {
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
  })

  describe('Authentication', () => {
    beforeEach(() => {
      mockGetIP.mockReturnValue('127.0.0.1')
      mockRateLimit.mockResolvedValue({ isAllowed: true, reset: 0 })
      mockGenerateCsrfToken.mockReturnValue('csrf-token-123')
    })

    it('should return 401 for non-existent user', async () => {
      ;(mockRequest.json as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        email: 'nonexistent@example.com',
        password: 'password123',
      })

      mockPrisma.user.findUnique.mockResolvedValue(null)

      const result = await POST(mockRequest)

      expect(result.status).toBe(401)
      const data = await result.json()
      expect(data.error).toBe('Invalid credentials')
      expect(verifyPassword).toHaveBeenCalledWith('password123', '$2a$10$dummyhashtopreventtimingattacksdummyhash')
    })

    it('should return 401 for wrong password', async () => {
      ;(mockRequest.json as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        email: 'user@example.com',
        password: 'wrongpassword',
      })

      const mockUser = {
        id: 'user-123',
        email: 'user@example.com',
        name: 'Test User',
        isAdmin: false,
        passwordHash: '$2a$10$hashedpassword',
      }

      mockPrisma.user.findUnique.mockResolvedValue(mockUser)
      mockVerifyPassword.mockResolvedValue(false)

      const result = await POST(mockRequest)

      expect(result.status).toBe(401)
      const data = await result.json()
      expect(data.error).toBe('Invalid credentials')
    })

    it('should return 400 when user has no workspaces', async () => {
      ;(mockRequest.json as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        email: 'user@example.com',
        password: 'password123',
      })

      const mockUser = {
        id: 'user-123',
        email: 'user@example.com',
        name: 'Test User',
        isAdmin: false,
        passwordHash: '$2a$10$hashedpassword',
      }

      mockPrisma.user.findUnique.mockResolvedValue(mockUser)
      mockVerifyPassword.mockResolvedValue(true)
      mockPrisma.workspaceMember.findMany.mockResolvedValue([])

      const result = await POST(mockRequest)

      expect(result.status).toBe(400)
      const data = await result.json()
      expect(data.error).toBe('User has no workspaces')
    })

    it('should return 403 when specified workspace not found', async () => {
      ;(mockRequest.json as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        email: 'user@example.com',
        password: 'password123',
        workspaceId: 'nonexistent-workspace',
      })

      const mockUser = {
        id: 'user-123',
        email: 'user@example.com',
        name: 'Test User',
        isAdmin: false,
        passwordHash: '$2a$10$hashedpassword',
      }

      const mockMemberships = [
        {
          userId: 'user-123',
          workspaceId: 'workspace-1',
          role: 'member',
          workspace: { id: 'workspace-1', name: 'Workspace 1' },
        },
      ]

      mockPrisma.user.findUnique.mockResolvedValue(mockUser)
      mockVerifyPassword.mockResolvedValue(true)
      mockPrisma.workspaceMember.findMany.mockResolvedValue(mockMemberships)

      const result = await POST(mockRequest)

      expect(result.status).toBe(403)
      const data = await result.json()
      expect(data.error).toBe('Workspace not found for user')
    })

    it('should login successfully with default workspace', async () => {
      ;(mockRequest.json as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        email: 'user@example.com',
        password: 'password123',
      })

      const mockUser = {
        id: 'user-123',
        email: 'user@example.com',
        name: 'Test User',
        isAdmin: false,
        passwordHash: '$2a$10$hashedpassword',
      }

      const mockMemberships = [
        {
          userId: 'user-123',
          workspaceId: 'workspace-1',
          role: 'admin',
          workspace: { id: 'workspace-1', name: 'Workspace 1' },
        },
      ]

      const mockSession = {
        session: { id: 'session-123', expiresAt: new Date() },
        ipAddress: '127.0.0.1',
      }

      mockPrisma.user.findUnique.mockResolvedValue(mockUser)
      mockVerifyPassword.mockResolvedValue(true)
      mockPrisma.workspaceMember.findMany.mockResolvedValue(mockMemberships)
      mockCreateSession.mockResolvedValue(mockSession)

      const result = await POST(mockRequest)

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data.user.id).toBe('user-123')
      expect(data.workspace.id).toBe('workspace-1')
      expect(data.membership.role).toBe('admin')

      expect(mockSetSessionCookie).toHaveBeenCalled()
      expect(mockSetCsrfCookieOnResponse).toHaveBeenCalled()
      expect(mockLogger.info).toHaveBeenCalled()
    })

    it('should login successfully with specified workspace', async () => {
      ;(mockRequest.json as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        email: 'user@example.com',
        password: 'password123',
        workspaceId: 'workspace-2',
      })

      const mockUser = {
        id: 'user-123',
        email: 'user@example.com',
        name: 'Test User',
        isAdmin: false,
        passwordHash: '$2a$10$hashedpassword',
      }

      const mockMemberships = [
        {
          userId: 'user-123',
          workspaceId: 'workspace-1',
          role: 'member',
          workspace: { id: 'workspace-1', name: 'Workspace 1' },
        },
        {
          userId: 'user-123',
          workspaceId: 'workspace-2',
          role: 'admin',
          workspace: { id: 'workspace-2', name: 'Workspace 2' },
        },
      ]

      const mockSession = {
        session: { id: 'session-123', expiresAt: new Date() },
        ipAddress: '127.0.0.1',
      }

      mockPrisma.user.findUnique.mockResolvedValue(mockUser)
      mockVerifyPassword.mockResolvedValue(true)
      mockPrisma.workspaceMember.findMany.mockResolvedValue(mockMemberships)
      mockCreateSession.mockResolvedValue(mockSession)

      const result = await POST(mockRequest)

      expect(result.status).toBe(200)
      const data = await result.json()
      expect(data.workspace.id).toBe('workspace-2')
      expect(data.membership.role).toBe('admin')
    })

    it('should set refresh token when rememberMe is true', async () => {
      ;(mockRequest.json as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        email: 'user@example.com',
        password: 'password123',
        rememberMe: true,
      })

      const mockUser = {
        id: 'user-123',
        email: 'user@example.com',
        name: 'Test User',
        isAdmin: false,
        passwordHash: '$2a$10$hashedpassword',
      }

      const mockMemberships = [
        {
          userId: 'user-123',
          workspaceId: 'workspace-1',
          role: 'member',
          workspace: { id: 'workspace-1', name: 'Workspace 1' },
        },
      ]

      const mockSession = {
        session: { id: 'session-123', expiresAt: new Date() },
        ipAddress: '127.0.0.1',
      }

      const mockRefreshToken = {
        token: 'refresh-token-123',
        expiresAt: new Date(),
      }

      mockPrisma.user.findUnique.mockResolvedValue(mockUser)
      mockVerifyPassword.mockResolvedValue(true)
      mockPrisma.workspaceMember.findMany.mockResolvedValue(mockMemberships)
      mockCreateSession.mockResolvedValue(mockSession)
      mockCreateRefreshToken.mockResolvedValue(mockRefreshToken)

      const result = await POST(mockRequest)

      expect(result.status).toBe(200)
      expect(mockCreateRefreshToken).toHaveBeenCalledWith('user-123', mockRequest)
      expect(mockSetRefreshCookie).toHaveBeenCalledWith(result, 'refresh-token-123', mockRefreshToken.expiresAt)
    })

    it('should handle database connection errors', async () => {
      ;(mockRequest.json as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        email: 'user@example.com',
        password: 'password123',
      })

      const dbError = { code: 'P1001', message: "Can't reach database server" }
      mockPrisma.user.findUnique.mockRejectedValue(dbError)

      const result = await POST(mockRequest)

      expect(result.status).toBe(503)
      const data = await result.json()
      expect(data.error).toContain('Database connection failed')
      // Note: P1001 errors don't call logger.error, they return early
    })

    it('should handle generic database errors', async () => {
      ;(mockRequest.json as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        email: 'user@example.com',
        password: 'password123',
      })

      const dbError = new Error('Some database error')
      mockPrisma.user.findUnique.mockRejectedValue(dbError)

      const result = await POST(mockRequest)

      expect(result.status).toBe(500)
      const data = await result.json()
      expect(data.error).toBe('Internal server error')
      expect(mockLogger.error).toHaveBeenCalledWith({ err: dbError }, 'Login error')
    })
  })

  describe('Email Normalization', () => {
    beforeEach(() => {
      mockGetIP.mockReturnValue('127.0.0.1')
      mockRateLimit.mockResolvedValue({ isAllowed: true, reset: 0 })
      mockGenerateCsrfToken.mockReturnValue('csrf-token-123')
    })

    it('should normalize email to lowercase and trim whitespace', async () => {
      mockGetIP.mockReturnValue('127.0.0.1')
      mockRateLimit.mockResolvedValue({ isAllowed: true })

      ;(mockRequest.json as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        email: '  User@Example.COM  ',
        password: 'password123',
      })

      const mockUser = {
        id: 'user-123',
        email: 'user@example.com',
        name: 'Test User',
        isAdmin: false,
        passwordHash: '$2a$10$hashedpassword',
      }

      const mockMemberships = [
        {
          userId: 'user-123',
          workspaceId: 'workspace-1',
          role: 'member',
          workspace: { id: 'workspace-1', name: 'Workspace 1' },
        },
      ]

      const mockSession = {
        session: { id: 'session-123', expiresAt: new Date() },
        ipAddress: '127.0.0.1',
      }

      mockPrisma.user.findUnique.mockResolvedValue(mockUser)
      mockVerifyPassword.mockResolvedValue(true)
      mockPrisma.workspaceMember.findMany.mockResolvedValue(mockMemberships)
      mockCreateSession.mockResolvedValue(mockSession)

      await POST(mockRequest)

      expect(mockPrisma.user.findUnique).toHaveBeenCalledWith({
        where: { email: 'user@example.com' }
      })
    })
  })

  describe('Response Structure', () => {
    beforeEach(() => {
      mockGetIP.mockReturnValue('127.0.0.1')
      mockRateLimit.mockResolvedValue({ isAllowed: true, reset: 0 })
      mockGenerateCsrfToken.mockReturnValue('csrf-token-123')
    })

    it('should include all required fields in successful response', async () => {
      ;(mockRequest.json as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        email: 'user@example.com',
        password: 'password123',
      })

      const mockUser = {
        id: 'user-123',
        email: 'user@example.com',
        name: 'Test User',
        isAdmin: true,
        passwordHash: '$2a$10$hashedpassword',
      }

      const mockMemberships = [
        {
          userId: 'user-123',
          workspaceId: 'workspace-1',
          role: 'admin',
          workspace: { id: 'workspace-1', name: 'Workspace 1' },
        },
      ]

      const mockSession = {
        session: { id: 'session-123', expiresAt: new Date() },
        ipAddress: '127.0.0.1',
      }

      mockPrisma.user.findUnique.mockResolvedValue(mockUser)
      mockVerifyPassword.mockResolvedValue(true)
      mockPrisma.workspaceMember.findMany.mockResolvedValue(mockMemberships)
      mockCreateSession.mockResolvedValue(mockSession)

      const result = await POST(mockRequest)

      expect(result.status).toBe(200)
      const data = await result.json()

      expect(data).toHaveProperty('user')
      expect(data).toHaveProperty('workspace')
      expect(data).toHaveProperty('membership')

      expect(data.user).toEqual({
        id: 'user-123',
        email: 'user@example.com',
        name: 'Test User',
        isAdmin: true,
      })
      expect(data.workspace).toEqual({
        id: 'workspace-1',
        name: 'Workspace 1',
      })
      expect(data.membership).toEqual({
        role: 'admin',
      })
    })
  })
})