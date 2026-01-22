import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/server/auth', () => ({
  getAuth: vi.fn(),
}))

vi.mock('@/lib/server/auth/password', () => ({
  hashPassword: vi.fn((pw) => Promise.resolve(`hashed_${pw}`)),
  verifyPassword: vi.fn((pw, hash) => Promise.resolve(hash === `hashed_${pw}`)),
}))

vi.mock('@/lib/server/db', () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
      create: vi.fn(),
    },
    session: {
      create: vi.fn(),
    },
  },
}))

describe('Auth API', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('POST /api/auth/login', () => {
    it('should return 400 for missing credentials', async () => {
      const req = new NextRequest('http://localhost:3000/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })

      const { POST } = await import('@/app/api/auth/login/route')
      const response = await POST(req)

      expect(response.status).toBe(400)
    })

    it('should return 401 for wrong password', async () => {
      const { prisma } = await import('@/lib/server/db')

      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: 'user-1',
        email: 'test@test.com',
        passwordHash: 'hashed_correct_password',
      } as any)

      const req = new NextRequest('http://localhost:3000/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'test@test.com', password: 'wrong_password' }),
      })

      const { POST } = await import('@/app/api/auth/login/route')
      const response = await POST(req)

      expect(response.status).toBe(401)
    })
  })

  describe('POST /api/auth/register', () => {
    it('should create user with valid data', async () => {
      const { prisma } = await import('@/lib/server/db')

      vi.mocked(prisma.user.findUnique).mockResolvedValue(null)
      vi.mocked(prisma.user.create).mockResolvedValue({
        id: 'new-user',
        email: 'new@test.com',
        name: 'New User',
      } as any)

      const req = new NextRequest('http://localhost:3000/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'new@test.com',
          password: 'SecurePass123!',
          name: 'New User',
        }),
      })

      const { POST } = await import('@/app/api/auth/register/route')
      const response = await POST(req)

      expect([200, 201]).toContain(response.status)
    })

    it('should reject duplicate email', async () => {
      const { prisma } = await import('@/lib/server/db')

      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: 'existing',
        email: 'existing@test.com',
      } as any)

      const req = new NextRequest('http://localhost:3000/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'existing@test.com',
          password: 'SecurePass123!',
          name: 'Test',
        }),
      })

      const { POST } = await import('@/app/api/auth/register/route')
      const response = await POST(req)

      expect(response.status).toBe(400)
    })
  })

  describe('POST /api/auth/logout', () => {
    it('should clear session', async () => {
      const { getAuth } = await import('@/lib/server/auth')

      vi.mocked(getAuth).mockResolvedValue({
        user: { id: 'user-1' },
        session: { id: 'sess-1' },
      } as any)

      const req = new NextRequest('http://localhost:3000/api/auth/logout', {
        method: 'POST',
      })

      const { POST } = await import('@/app/api/auth/logout/route')
      const response = await POST(req)

      expect(response.status).toBe(200)
    })
  })
})
