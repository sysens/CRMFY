import { describe, it, expect, vi, beforeEach } from 'vitest'
import { GET } from '../route'
import { NextRequest } from 'next/server'

// Mock dependencies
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

import { prisma } from '@/lib/server/db'
import { hashToken } from '@/lib/server/auth'

// Type definitions for mocks
type MockFunction<T = unknown> = {
  (...args: unknown[]): T
  mockResolvedValue: (value: T) => MockFunction<T>
  mockRejectedValue: (value: unknown) => MockFunction<T>
  mockReturnValue: (value: T) => MockFunction<T>
  mockImplementation: (impl: (...args: unknown[]) => T) => MockFunction<T>
  mockResolvedValueOnce: (value: T) => MockFunction<T>
  mockRejectedValueOnce: (value: unknown) => MockFunction<T>
  mock: {
    calls: unknown[][]
  }
}

// Properly typed mocks
const mockPrisma = prisma as unknown as {
  user: {
    findFirst: MockFunction
    update: MockFunction
  }
}

const mockHashToken = hashToken as unknown as MockFunction<string>

describe('Verify Email API', () => {
  let mockRequest: NextRequest

  beforeEach(() => {
    vi.clearAllMocks()

    // Create mock request with URL property
    mockRequest = {
      url: 'https://example.com/api/auth/verify-email',
    } as any as NextRequest
  })

  // Helper function to create mock request with specific URL
  const createMockRequest = (url: string): NextRequest => ({
    url,
  } as any as NextRequest)

  describe('Token Validation', () => {
    it('should redirect to login with error when token is missing', async () => {
      // Request without token parameter
      const result = await GET(mockRequest)

      expect(result.status).toBe(307)
      expect(result.headers.get('location')).toBe('https://example.com/login?error=Invalid%20token')
    })

    it('should redirect to login with error when token is empty string', async () => {
      // Mock URL with empty token
      const requestWithEmptyToken = {
        url: 'https://example.com/api/auth/verify-email?token=',
      } as any as NextRequest

      const result = await GET(requestWithEmptyToken)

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
        pendingEmail: null, // No pending email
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
        pendingEmail: '', // Empty pending email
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

    it('should successfully verify email and redirect to dashboard', async () => {
      const mockRequest = createMockRequest('https://example.com/api/auth/verify-email?token=valid-token')
      const mockUser = {
        id: 'user-123',
        pendingEmail: 'newemail@example.com',
        email: 'oldemail@example.com',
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
      expect(result.headers.get('location')).toBe('https://example.com/dashboard/settings?success=Email%20tasdiqlandi')

      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user-123' },
        data: {
          email: 'newemail@example.com',
          pendingEmail: null,
          emailVerificationToken: null,
          emailVerificationExpires: null,
        },
      })
    })

    it('should handle email verification with different pending email', async () => {
      const mockRequest = createMockRequest('https://example.com/api/auth/verify-email?token=another-token')
      const mockUser = {
        id: 'user-456',
        pendingEmail: 'updated@example.com',
        email: 'current@example.com',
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
      expect(result.headers.get('location')).toBe('https://example.com/dashboard/settings?success=Email%20tasdiqlandi')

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

      // Mock console.error to avoid test output pollution
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

      const result = await GET(mockRequest)

      expect(result.status).toBe(307)
      expect(result.headers.get('location')).toBe('https://example.com/login?error=Verification%20failed')

      expect(consoleSpy).toHaveBeenCalledWith('Email verification error:', dbError)

      consoleSpy.mockRestore()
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

      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

      const result = await GET(mockRequest)

      expect(result.status).toBe(307)
      expect(result.headers.get('location')).toBe('https://example.com/login?error=Verification%20failed')

      expect(consoleSpy).toHaveBeenCalledWith('Email verification error:', prismaError)

      consoleSpy.mockRestore()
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

      const callArgs = (mockPrisma.user.findFirst as any).mock.calls[0][0]
      const currentTime = new Date()
      const gtCondition = callArgs.where.emailVerificationExpires.gt

      // The gt condition should be close to current time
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

    it('should redirect to correct success URL', async () => {
      const mockRequest = createMockRequest('https://test.example.com/api/auth/verify-email?token=valid')
      const mockUser = {
        id: 'user-123',
        pendingEmail: 'verified@example.com',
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
      expect(result.headers.get('location')).toBe('https://test.example.com/dashboard/settings?success=Email%20tasdiqlandi')
    })
  })
})