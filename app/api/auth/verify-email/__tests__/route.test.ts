import { describe, it, expect, vi, beforeEach, Mock } from 'vitest'
import { GET } from '../route'
import { NextRequest } from 'next/server'

vi.mock('@/lib/server/db', () => ({
  prisma: {
    user: {
      findFirst: vi.fn(),
      update: vi.fn(),
    },
  },
}))

vi.mock('@/lib/server/auth', () => ({
  hashToken: vi.fn(),
}))

vi.mock('@/lib/server/auth/redis-session', () => ({
  updateUserInAllSessions: vi.fn(),
}))

vi.mock('@/lib/server/email', () => ({ sendEmail: vi.fn(async () => ({ success: true })) }))

vi.mock('@/lib/server/logger', () => ({
  logger: {
    error: vi.fn(),
  },
}))

import { prisma } from '@/lib/server/db'
import { hashToken } from '@/lib/server/auth'
import { updateUserInAllSessions } from '@/lib/server/auth/redis-session'
import { sendEmail } from '@/lib/server/email'
import { logger } from '@/lib/server/logger'

const mockPrisma = {
  user: {
    findFirst: prisma.user.findFirst as Mock,
    update: prisma.user.update as Mock,
  },
}

const mockHashToken = hashToken as Mock
const mockLoggerError = logger.error as Mock

describe('Verify Email API', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  function createMockRequest(url: string): NextRequest {
    return new NextRequest(url)
  }

  describe('Token Validation', () => {
    it('should redirect to login with error when token is missing', async () => {
      const mockRequest = createMockRequest('https://example.com/api/auth/verify-email')

      const result = await GET(mockRequest)

      expect(result.status).toBe(307)
      expect(result.headers.get('location')).toBe('https://example.com/login?error=Invalid%20token')
    })

    it('should redirect to login with error when token is empty string', async () => {
      const mockRequest = createMockRequest('https://example.com/api/auth/verify-email?token=')

      const result = await GET(mockRequest)

      expect(result.status).toBe(307)
      expect(result.headers.get('location')).toBe('https://example.com/login?error=Invalid%20token')
    })
  })

  describe('User Verification', () => {
    beforeEach(() => {
      mockHashToken.mockReturnValue('hashed-token-123')
    })

    it('should redirect to login when user not found', async () => {
      const mockRequest = createMockRequest('https://example.com/api/auth/verify-email?token=valid-token')
      mockPrisma.user.findFirst.mockResolvedValue(null)

      const result = await GET(mockRequest)

      expect(result.status).toBe(307)
      expect(result.headers.get('location')).toBe('https://example.com/login?error=Token%20expired%20or%20invalid')
      expect(prisma.user.findFirst).toHaveBeenCalledWith({
        where: {
          emailVerificationToken: 'hashed-token-123',
          emailVerificationExpires: {
            gt: expect.any(Date),
          },
        },
      })
    })

    it('should redirect to login when user has no pendingEmail', async () => {
      const mockRequest = createMockRequest('https://example.com/api/auth/verify-email?token=valid-token')
      const mockUser = {
        id: 'user-123',
        pendingEmail: null,
      }
      mockPrisma.user.findFirst.mockResolvedValue(mockUser)

      const result = await GET(mockRequest)

      expect(result.status).toBe(307)
      expect(result.headers.get('location')).toBe('https://example.com/login?error=Token%20expired%20or%20invalid')
    })

    it('should redirect to login when user has empty pendingEmail', async () => {
      const mockRequest = createMockRequest('https://example.com/api/auth/verify-email?token=valid-token')
      const mockUser = {
        id: 'user-123',
        pendingEmail: '',
      }
      mockPrisma.user.findFirst.mockResolvedValue(mockUser)

      const result = await GET(mockRequest)

      expect(result.status).toBe(307)
      expect(result.headers.get('location')).toBe('https://example.com/login?error=Token%20expired%20or%20invalid')
    })
  })

  describe('Successful Email Verification', () => {
    beforeEach(() => {
      mockHashToken.mockReturnValue('hashed-token-456')
    })

    it('should successfully verify email and redirect to login success state', async () => {
      const mockRequest = createMockRequest('https://example.com/api/auth/verify-email?token=valid-token')
      const mockUser = {
        id: 'user-123',
        pendingEmail: 'newemail@example.com',
        email: 'oldemail@example.com',
        name: 'Ali',
        avatarUrl: null,
        isAdmin: false,
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
      }

      mockPrisma.user.findFirst.mockResolvedValue(mockUser)
      mockPrisma.user.update.mockResolvedValue({
        ...mockUser,
        email: 'newemail@example.com',
        pendingEmail: null,
        emailVerificationToken: null,
        emailVerificationExpires: null,
      })

      const result = await GET(mockRequest)

      expect(result.status).toBe(307)
      expect(result.headers.get('location')).toBe('https://example.com/login?verified=success')

      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user-123' },
        data: {
          email: 'newemail@example.com',
          pendingEmail: null,
          emailVerificationToken: null,
          emailVerificationExpires: null,
        },
      })
      // Ochiq sessiyalar keshi yangi emailni ko'rishi kerak.
      expect(updateUserInAllSessions).toHaveBeenCalledWith({
        id: 'user-123',
        email: 'newemail@example.com',
        name: 'Ali',
        avatarUrl: null,
        isAdmin: false,
        createdAt: '2026-01-01T00:00:00.000Z',
      })
      // Hisob egallab olinsa, egasi buni eski manzilidan biladi.
      expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'oldemail@example.com' }))
    })

    it('should still report success when only the session cache refresh fails', async () => {
      const mockUser = {
        id: 'user-123',
        pendingEmail: 'newemail@example.com',
        email: 'oldemail@example.com',
        createdAt: new Date(),
      }
      mockPrisma.user.findFirst.mockResolvedValue(mockUser)
      mockPrisma.user.update.mockResolvedValue({ ...mockUser, email: 'newemail@example.com' })
      vi.mocked(updateUserInAllSessions).mockRejectedValueOnce(new Error('redis down'))

      const result = await GET(createMockRequest('https://example.com/api/auth/verify-email?token=valid-token'))

      expect(result.headers.get('location')).toBe('https://example.com/login?verified=success')
      expect(mockLoggerError).toHaveBeenCalledTimes(1)
    })

    it('should handle email verification with different pending email', async () => {
      const mockRequest = createMockRequest('https://example.com/api/auth/verify-email?token=another-token')
      const mockUser = {
        id: 'user-456',
        pendingEmail: 'updated@example.com',
        email: 'current@example.com',
        createdAt: new Date(),
      }

      mockPrisma.user.findFirst.mockResolvedValue(mockUser)
      mockPrisma.user.update.mockResolvedValue({
        ...mockUser,
        email: 'updated@example.com',
        pendingEmail: null,
        emailVerificationToken: null,
        emailVerificationExpires: null,
      })

      const result = await GET(mockRequest)

      expect(result.status).toBe(307)
      expect(result.headers.get('location')).toBe('https://example.com/login?verified=success')

      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user-456' },
        data: {
          email: 'updated@example.com',
          pendingEmail: null,
          emailVerificationToken: null,
          emailVerificationExpires: null,
        },
      })
    })
  })

  describe('Database Error Handling', () => {
    beforeEach(() => {
      mockHashToken.mockReturnValue('hashed-token-789')
    })

    it('should redirect to login when database update fails', async () => {
      const mockRequest = createMockRequest('https://example.com/api/auth/verify-email?token=valid-token')
      const mockUser = {
        id: 'user-123',
        pendingEmail: 'newemail@example.com',
      }

      mockPrisma.user.findFirst.mockResolvedValue(mockUser)
      const dbError = new Error('Database connection failed')
      mockPrisma.user.update.mockRejectedValue(dbError)

      const result = await GET(mockRequest)

      expect(result.status).toBe(307)
      expect(result.headers.get('location')).toBe('https://example.com/login?error=Verification%20failed')

      expect(mockLoggerError).toHaveBeenCalledWith({ err: dbError }, 'Email verification error')
    })

    it('should handle Prisma-specific errors', async () => {
      const mockRequest = createMockRequest('https://example.com/api/auth/verify-email?token=valid-token')
      const mockUser = {
        id: 'user-123',
        pendingEmail: 'newemail@example.com',
      }

      mockPrisma.user.findFirst.mockResolvedValue(mockUser)
      const prismaError = { code: 'P1001', message: 'Database connection failed' }
      mockPrisma.user.update.mockRejectedValue(prismaError)

      const result = await GET(mockRequest)

      expect(result.status).toBe(307)
      expect(result.headers.get('location')).toBe('https://example.com/login?error=Verification%20failed')

      expect(mockLoggerError).toHaveBeenCalledWith({ err: prismaError }, 'Email verification error')
    })
  })

  describe('Token Hashing', () => {
    it('should hash the token using hashToken function', async () => {
      const mockRequest = createMockRequest('https://example.com/api/auth/verify-email?token=my-token')
      mockHashToken.mockReturnValue('hashed-my-token')
      mockPrisma.user.findFirst.mockResolvedValue(null)

      await GET(mockRequest)

      expect(hashToken).toHaveBeenCalledWith('my-token')
      expect(prisma.user.findFirst).toHaveBeenCalledWith({
        where: {
          emailVerificationToken: 'hashed-my-token',
          emailVerificationExpires: {
            gt: expect.any(Date),
          },
        },
      })
    })
  })

  describe('Expiration Date Validation', () => {
    it('should check that emailVerificationExpires is greater than current time', async () => {
      const mockRequest = createMockRequest('https://example.com/api/auth/verify-email?token=token-123')
      mockHashToken.mockReturnValue('hashed-token-123')
      mockPrisma.user.findFirst.mockResolvedValue(null)

      await GET(mockRequest)

      expect(prisma.user.findFirst).toHaveBeenCalledWith({
        where: {
          emailVerificationToken: 'hashed-token-123',
          emailVerificationExpires: {
            gt: expect.any(Date),
          },
        },
      })

      const callArgs = mockPrisma.user.findFirst.mock.calls[0][0]
      const currentTime = new Date()
      const gtCondition = callArgs.where.emailVerificationExpires.gt

      expect(gtCondition.getTime()).toBeLessThanOrEqual(currentTime.getTime() + 1000)
      expect(gtCondition.getTime()).toBeGreaterThanOrEqual(currentTime.getTime() - 1000)
    })
  })

  describe('URL Redirect Construction', () => {
    it('should use the request URL as base for redirects', async () => {
      const mockRequest = createMockRequest('https://myapp.com/api/auth/verify-email')

      const result = await GET(mockRequest)

      expect(result.status).toBe(307)
      const location = result.headers.get('location')
      expect(location).toBe('https://myapp.com/login?error=Invalid%20token')
    })

    it('should redirect to the public APP_URL when next start reports localhost as the request origin', async () => {
      vi.stubEnv('APP_URL', 'https://crm.example.uz')
      try {
        const result = await GET(createMockRequest('http://localhost:3000/api/auth/verify-email'))
        expect(result.headers.get('location')).toBe('https://crm.example.uz/login?error=Invalid%20token')
      } finally {
        vi.unstubAllEnvs()
      }
    })

    it('should redirect to correct success URL', async () => {
      const mockRequest = createMockRequest('https://test.example.com/api/auth/verify-email?token=valid')
      const mockUser = {
        id: 'user-123',
        pendingEmail: 'verified@example.com',
        createdAt: new Date(),
      }

      mockHashToken.mockReturnValue('hashed-valid')
      mockPrisma.user.findFirst.mockResolvedValue(mockUser)
      mockPrisma.user.update.mockResolvedValue({
        ...mockUser,
        email: 'verified@example.com',
        pendingEmail: null,
        emailVerificationToken: null,
        emailVerificationExpires: null,
      })

      const result = await GET(mockRequest)

      expect(result.status).toBe(307)
      expect(result.headers.get('location')).toBe('https://test.example.com/login?verified=success')
    })
  })
})
