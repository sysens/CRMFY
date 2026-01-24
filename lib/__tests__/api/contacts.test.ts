import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import type { Contact, Role } from '@prisma/client'

interface MockAuthContext {
  user: { id: string; email: string; name: string }
  workspace: { id: string; name: string }
  membership: { role: Role; workspaceId: string; userId: string }
  session: { id: string; userId: string; workspaceId: string }
}

interface MockContact {
  id: string
  name: string
  email?: string | null
  phone?: string | null
  workspaceId?: string
}

// Mock dependencies
vi.mock('@/lib/server/db', () => ({
  prisma: {
    contact: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      count: vi.fn(),
    },
    customFieldValue: {
      findMany: vi.fn(),
    },
  },
}))

vi.mock('@/lib/server/auth', () => ({
  getAuth: vi.fn(),
}))

vi.mock('@/lib/server/csrf', () => ({
  validateCsrfToken: vi.fn(() => true),
  isMutatingMethod: vi.fn((method) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)),
}))

describe('Contacts API', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('GET /api/contacts', () => {
    it('should return unauthorized without session', async () => {
      const { getAuth } = await import('@/lib/server/auth')
      vi.mocked(getAuth).mockResolvedValue(null)

      const req = new NextRequest('http://localhost:3000/api/contacts')

      // Import after mocks are set up
      const { GET } = await import('@/app/api/contacts/route')
      const response = await GET(req)

      expect(response.status).toBe(401)
    })

      it('should return contacts list when authenticated', async () => {
        const { getAuth } = await import('@/lib/server/auth')
        const { prisma } = await import('@/lib/server/db')

        const mockAuth: MockAuthContext = {
          user: { id: 'user-1', email: 'test@test.com', name: 'Test' },
          workspace: { id: 'ws-1', name: 'Workspace' },
          membership: { role: 'admin', workspaceId: 'ws-1', userId: 'user-1' },
          session: { id: 'sess-1', userId: 'user-1', workspaceId: 'ws-1' },
        }
        vi.mocked(getAuth).mockResolvedValue(mockAuth as ReturnType<typeof getAuth> extends Promise<infer T> ? T : never)

        const mockContacts: MockContact[] = [
          { id: 'c1', name: 'John', email: 'john@test.com', phone: '+998901234567' },
        ]
        vi.mocked(prisma.contact.findMany).mockResolvedValue(mockContacts as Contact[])
      vi.mocked(prisma.contact.count).mockResolvedValue(1)
      vi.mocked(prisma.customFieldValue.findMany).mockResolvedValue([])

      const req = new NextRequest('http://localhost:3000/api/contacts')
      const { GET } = await import('@/app/api/contacts/route')
      const response = await GET(req)

      expect(response.status).toBe(200)
      const data = await response.json()
      expect(data).toBeDefined()
      // Response should contain contact data
      expect(data).toBeTruthy()
    })
  })

  describe('POST /api/contacts', () => {
      it('should create contact with valid data', async () => {
        const { getAuth } = await import('@/lib/server/auth')
        const { prisma } = await import('@/lib/server/db')

        const mockAuth: MockAuthContext = {
          user: { id: 'user-1', email: 'test@test.com', name: 'Test' },
          workspace: { id: 'ws-1', name: 'Workspace' },
          membership: { role: 'admin', workspaceId: 'ws-1', userId: 'user-1' },
          session: { id: 'sess-1', userId: 'user-1', workspaceId: 'ws-1' },
        }
        vi.mocked(getAuth).mockResolvedValue(mockAuth as ReturnType<typeof getAuth> extends Promise<infer T> ? T : never)

        const newContact: MockContact = {
          id: 'new-contact',
          name: 'New Contact',
          email: 'new@test.com',
          phone: '+998901234567',
        }
        vi.mocked(prisma.contact.create).mockResolvedValue(newContact as Contact)

      const req = new NextRequest('http://localhost:3000/api/contacts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'valid-token' },
        body: JSON.stringify({ name: 'New Contact', phone: '+998901234567' }),
      })

      const { POST } = await import('@/app/api/contacts/route')
      const response = await POST(req)

      expect([200, 201]).toContain(response.status)
    })

      it('should reject invalid phone number', async () => {
        const { getAuth } = await import('@/lib/server/auth')

        const mockAuth: MockAuthContext = {
          user: { id: 'user-1', email: 'test@test.com', name: 'Test' },
          workspace: { id: 'ws-1', name: 'Workspace' },
          membership: { role: 'admin', workspaceId: 'ws-1', userId: 'user-1' },
          session: { id: 'sess-1', userId: 'user-1', workspaceId: 'ws-1' },
        }
        vi.mocked(getAuth).mockResolvedValue(mockAuth as ReturnType<typeof getAuth> extends Promise<infer T> ? T : never)

      const req = new NextRequest('http://localhost:3000/api/contacts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'valid-token' },
        body: JSON.stringify({ name: '', phone: 'invalid' }),
      })

      const { POST } = await import('@/app/api/contacts/route')
      const response = await POST(req)

      expect(response.status).toBe(400)
    })
  })
})
