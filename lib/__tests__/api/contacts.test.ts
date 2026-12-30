import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { PrismaClientKnownRequestError } from '@prisma/client/runtime/client'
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

type PrismaMock = {
  $transaction: ReturnType<typeof vi.fn>
  contact: {
    findMany: ReturnType<typeof vi.fn>
    findUnique: ReturnType<typeof vi.fn>
    findFirst: ReturnType<typeof vi.fn>
    create: ReturnType<typeof vi.fn>
    update: ReturnType<typeof vi.fn>
    delete: ReturnType<typeof vi.fn>
    count: ReturnType<typeof vi.fn>
  }
  customFieldValue: {
    findMany: ReturnType<typeof vi.fn>
  }
  workspaceMember: {
    findUnique: ReturnType<typeof vi.fn>
    findMany: ReturnType<typeof vi.fn>
  }
}

const prismaMock: PrismaMock = {
  $transaction: vi.fn(async <T>(callback: (tx: PrismaMock) => Promise<T>) => callback(prismaMock)),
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
  workspaceMember: {
    findUnique: vi.fn(),
    findMany: vi.fn(),
  },
}

// Mock dependencies
vi.mock('@/lib/server/db', () => ({
  prisma: prismaMock,
}))

vi.mock('@/lib/server/auth', () => ({
  getAuth: vi.fn(),
}))

vi.mock('@/lib/server/csrf', () => ({
  validateCsrfToken: vi.fn(() => Promise.resolve({ valid: true })),
  isMutatingMethod: vi.fn((method) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)),
}))

vi.mock('@/lib/server/rate-limit', () => ({
  checkRateLimit: vi.fn(() => Promise.resolve({ allowed: true })),
  getIP: vi.fn(() => '127.0.0.1'),
  resolveRateLimitOnError: vi.fn((strategy: 'allow' | 'deny' | 'memory-fallback') => strategy),
}))

vi.mock('@/lib/server/permissions', () => ({
  hasPermissionForAuth: vi.fn(() => Promise.resolve(true)),
  hasResourceActionForAuth: vi.fn(() => Promise.resolve(true)),
  canAccessEntity: vi.fn(() => Promise.resolve(true)),
  checkPermission: vi.fn(async (req: NextRequest) => {
    const { getAuth } = await import('@/lib/server/auth')
    const auth = await getAuth(req)
    if (!auth) return { error: 'Unauthorized', status: 401 as const }
    return { auth }
  }),
}))

vi.mock('@/lib/server/services/contact/contact.service', () => ({
  contactService: {
    findMany: vi.fn(() => Promise.resolve({
      data: [{ id: 'c1', name: 'John', email: 'john@test.com', phone: '+998901234567' }],
      pagination: { total: 1, page: 1, limit: 50, totalPages: 1, nextCursor: null, hasMore: false },
    })),
  },
}))

vi.mock('@/lib/server/contacts', () => ({
  IdentityConflictError: class IdentityConflictError extends Error {},
  assertNoIdentifierConflicts: vi.fn(() => Promise.resolve()),
  findContactByIdentifiers: vi.fn(() => Promise.resolve(null)),
  getWorkspacePhoneCountry: vi.fn(() => Promise.resolve(null)),
  normalizeEmail: vi.fn((value: string | null | undefined) => value ?? null),
  normalizePhone: vi.fn((value: string | null | undefined) => value ?? null),
  formatName: vi.fn((value: string | null | undefined) => value ?? null),
  upsertIdentitiesForContact: vi.fn(() => Promise.resolve()),
}))

vi.mock('@/lib/server/custom-fields', () => ({
  assertRequiredCustomFields: vi.fn(() => Promise.resolve()),
  getCustomFieldValidationMessage: vi.fn(() => 'Custom field validation failed'),
  upsertCustomFieldValues: vi.fn(() => Promise.resolve()),
}))

vi.mock('@/lib/server/db/cache', () => ({
  invalidateEntityCache: vi.fn(() => Promise.resolve()),
}))

vi.mock('@/lib/server/lead-sources', () => ({
  ensureLeadSource: vi.fn(() => Promise.resolve({ id: 'source-1', slug: 'manual', name: 'Manual' })),
  getLeadSourceByIdOrSlug: vi.fn(() => Promise.resolve(null)),
  slugifyLeadSource: vi.fn((value: string) => value.toLowerCase().trim()),
}))

vi.mock('@/lib/server/workspace-settings', () => ({
  isWorkspaceModuleEnabled: vi.fn(() => Promise.resolve(false)),
}))

vi.mock('@/lib/server/events', () => ({
  recordTimelineEvent: vi.fn(() => Promise.resolve()),
}))

vi.mock('@/lib/server/entity-preferences', () => ({
  resolveServiceTypeContext: vi.fn(() => Promise.resolve({ id: 'service-1', key: 'general' })),
  resolveEducationPreference: vi.fn(() => Promise.resolve({ universityId: null, facultyId: null, programId: null })),
  getEntityPreferenceErrorMessage: vi.fn(() => 'Invalid entity preference input'),
}))

vi.mock('@/lib/server/serialization', () => ({
  serializeEntityWithCustomFields: vi.fn(async (_entityType: string, _workspaceId: string, loader: () => Promise<MockContact | null>) => loader()),
  serializeEntitiesWithCustomFields: vi.fn(async (_entityType: string, _workspaceId: string, entities: MockContact[]) => entities),
}))

vi.mock('@/lib/server/audit-logger', () => ({
  createAuditLog: vi.fn(() => Promise.resolve()),
  AuditAction: {
    CREATE: 'CREATE',
    UPDATE: 'UPDATE',
  },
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
    }, 15000)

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

    it('should scope list to current owner when contacts:view_all is missing', async () => {
      const { getAuth } = await import('@/lib/server/auth')
      const { hasPermissionForAuth } = await import('@/lib/server/permissions')
      const { contactService } = await import('@/lib/server/services/contact/contact.service')

      const mockAuth: MockAuthContext = {
        user: { id: 'user-1', email: 'test@test.com', name: 'Test' },
        workspace: { id: 'ws-1', name: 'Workspace' },
        membership: { role: 'custom', workspaceId: 'ws-1', userId: 'user-1' },
        session: { id: 'sess-1', userId: 'user-1', workspaceId: 'ws-1' },
      }
      vi.mocked(getAuth).mockResolvedValue(mockAuth as ReturnType<typeof getAuth> extends Promise<infer T> ? T : never)
      vi.mocked(hasPermissionForAuth).mockImplementation(async (_auth, permission) => permission !== 'contacts:view_all')

      const req = new NextRequest('http://localhost:3000/api/contacts')
      const { GET } = await import('@/app/api/contacts/route')
      const response = await GET(req)

      expect(response.status).toBe(200)
      expect(vi.mocked(contactService.findMany)).toHaveBeenCalledWith(
        expect.objectContaining({
          canViewAll: false,
          ownerId: 'user-1',
          userId: 'user-1',
        })
      )
    })

    it('should reject owner filter for another user without contacts:view_all', async () => {
      const { getAuth } = await import('@/lib/server/auth')
      const { hasPermissionForAuth } = await import('@/lib/server/permissions')

      const mockAuth: MockAuthContext = {
        user: { id: 'user-1', email: 'test@test.com', name: 'Test' },
        workspace: { id: 'ws-1', name: 'Workspace' },
        membership: { role: 'custom', workspaceId: 'ws-1', userId: 'user-1' },
        session: { id: 'sess-1', userId: 'user-1', workspaceId: 'ws-1' },
      }
      vi.mocked(getAuth).mockResolvedValue(mockAuth as ReturnType<typeof getAuth> extends Promise<infer T> ? T : never)
      vi.mocked(hasPermissionForAuth).mockImplementation(async (_auth, permission) => permission !== 'contacts:view_all')

      const req = new NextRequest('http://localhost:3000/api/contacts?ownerId=user-2')
      const { GET } = await import('@/app/api/contacts/route')
      const response = await GET(req)

      expect(response.status).toBe(403)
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

    it('should return conflict when identity write fails after base contact persistence', async () => {
      const { getAuth } = await import('@/lib/server/auth')
      const { prisma } = await import('@/lib/server/db')
      const contactsModule = await import('@/lib/server/contacts')

      const mockAuth: MockAuthContext = {
        user: { id: 'user-1', email: 'test@test.com', name: 'Test' },
        workspace: { id: 'ws-1', name: 'Workspace' },
        membership: { role: 'admin', workspaceId: 'ws-1', userId: 'user-1' },
        session: { id: 'sess-1', userId: 'user-1', workspaceId: 'ws-1' },
      }
      vi.mocked(getAuth).mockResolvedValue(mockAuth as ReturnType<typeof getAuth> extends Promise<infer T> ? T : never)
      vi.mocked(prisma.contact.create).mockResolvedValue({
        id: 'contact-1',
        name: 'New Contact',
        email: 'new@test.com',
        phone: '+998901234567',
      } as Contact)
      vi.mocked(contactsModule.upsertIdentitiesForContact).mockRejectedValue(
        new contactsModule.IdentityConflictError('Identity already linked to another contact')
      )

      const req = new NextRequest('http://localhost:3000/api/contacts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'valid-token' },
        body: JSON.stringify({
          name: 'New Contact',
          phone: '+998901234567',
          identities: [{ provider: 'telegram', externalId: 'tg:1', username: 'user1' }],
        }),
      })

      const { POST } = await import('@/app/api/contacts/route')
      const response = await POST(req)

      expect(response.status).toBe(409)
      expect(prisma.$transaction).toHaveBeenCalledTimes(1)
    })
  })

  describe('POST /api/contacts dedupe', () => {
    const adminAuth: MockAuthContext = {
      user: { id: 'user-1', email: 'test@test.com', name: 'Test' },
      workspace: { id: 'ws-1', name: 'Workspace' },
      membership: { role: 'custom', workspaceId: 'ws-1', userId: 'user-1' },
      session: { id: 'sess-1', userId: 'user-1', workspaceId: 'ws-1' },
    }

    it('returns 409 with existingId when the matched contact is not editable by the user', async () => {
      const { getAuth } = await import('@/lib/server/auth')
      const { prisma } = await import('@/lib/server/db')
      const contactsModule = await import('@/lib/server/contacts')
      const permissions = await import('@/lib/server/permissions')

      vi.mocked(getAuth).mockResolvedValue(adminAuth as ReturnType<typeof getAuth> extends Promise<infer T> ? T : never)
      vi.mocked(contactsModule.findContactByIdentifiers).mockResolvedValueOnce({
        id: 'existing-1',
        workspaceId: 'ws-1',
        ownerId: 'other-user',
        leadSourceId: null,
        name: 'Existing',
        email: null,
        phone: '+998901234567',
        deletedAt: null,
        createdAt: new Date(),
      })
      vi.mocked(permissions.canAccessEntity).mockResolvedValueOnce(false)

      const req = new NextRequest('http://localhost:3000/api/contacts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'valid-token' },
        body: JSON.stringify({ name: 'Someone', phone: '+998901234567' }),
      })

      const { POST } = await import('@/app/api/contacts/route')
      const response = await POST(req)

      expect(response.status).toBe(409)
      const data = await response.json()
      expect(data).toMatchObject({ code: 'CONTACT_EXISTS', existingId: 'existing-1' })
      expect(prisma.contact.update).not.toHaveBeenCalled()
      expect(prisma.contact.create).not.toHaveBeenCalled()
    })

    it('only fills empty fields of an editable matched contact (never blanks the name)', async () => {
      const { getAuth } = await import('@/lib/server/auth')
      const { prisma } = await import('@/lib/server/db')
      const contactsModule = await import('@/lib/server/contacts')

      vi.mocked(getAuth).mockResolvedValue(adminAuth as ReturnType<typeof getAuth> extends Promise<infer T> ? T : never)
      vi.mocked(contactsModule.findContactByIdentifiers).mockResolvedValueOnce({
        id: 'existing-2',
        workspaceId: 'ws-1',
        ownerId: 'user-1',
        leadSourceId: null,
        serviceTypeId: 'service-1',
        name: 'Existing Name',
        email: null,
        phone: '+998901234567',
        deletedAt: null,
        createdAt: new Date(),
      })
      vi.mocked(prisma.contact.findFirst).mockResolvedValue({ id: 'existing-2', name: 'Existing Name' } as Contact)

      const req = new NextRequest('http://localhost:3000/api/contacts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'valid-token' },
        body: JSON.stringify({ phone: '+998901234567', email: 'new@test.com' }),
      })

      const { POST } = await import('@/app/api/contacts/route')
      const response = await POST(req)

      expect(response.status).toBe(200)
      expect(prisma.contact.create).not.toHaveBeenCalled()
      expect(prisma.contact.update).toHaveBeenCalledWith({
        where: { id: 'existing-2', workspaceId: 'ws-1' },
        data: { email: 'new@test.com' },
      })
    })

    async function postContact(body: unknown, existingContact: Record<string, unknown> | null = null) {
      const { getAuth } = await import('@/lib/server/auth')
      const contactsModule = await import('@/lib/server/contacts')
      vi.mocked(getAuth).mockResolvedValue(adminAuth as never)
      vi.mocked(contactsModule.upsertIdentitiesForContact).mockResolvedValue(undefined as never)
      vi.mocked(contactsModule.findContactByIdentifiers).mockResolvedValue(existingContact as never)

      const { POST } = await import('@/app/api/contacts/route')
      return POST(
        new NextRequest('http://localhost:3000/api/contacts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
      )
    }

    it('hides the id of a matched contact the user may not even view', async () => {
      const permissions = await import('@/lib/server/permissions')
      vi.mocked(permissions.canAccessEntity).mockResolvedValueOnce(false).mockResolvedValueOnce(false)

      const response = await postContact(
        { name: 'Someone', phone: '+998901234567' },
        { id: 'existing-1', ownerId: 'other-user', name: 'Existing' }
      )

      expect(response.status).toBe(409)
      const data = await response.json()
      expect(data.code).toBe('CONTACT_EXISTS')
      expect(data).not.toHaveProperty('existingId')
      expect(data.error).toContain('boshqa xodimga biriktirilgan')

      vi.mocked(permissions.canAccessEntity).mockResolvedValueOnce(false).mockResolvedValueOnce(false)
      const ownerless = await postContact(
        { name: 'Someone', phone: '+998901234567' },
        { id: 'existing-1', ownerId: null, name: 'Existing' }
      )
      expect((await ownerless.json()).error).toContain("mas'ul xodim biriktirilmagan")
    })

    it('rejects an empty contact and a phone that is not a number', async () => {
      const blank = await postContact({ name: '  ', email: '' })
      expect(blank.status).toBe(400)

      const badPhone = await postContact({ name: 'Ali', phone: 'abc12' })
      expect(badPhone.status).toBe(400)
      expect((await badPhone.json()).error).toBe("Noto'g'ri telefon formati")
      expect(prismaMock.contact.create).not.toHaveBeenCalled()
    })

    it('keeps randevu numbers only when the residence module is on and never overwrites them', async () => {
      const { isWorkspaceModuleEnabled } = await import('@/lib/server/workspace-settings')
      const body = { name: 'Ali', randevuRegistrationNumber: '2026-11-0000001', randevuDocumentNumber: 'AB1234567' }
      prismaMock.contact.create.mockResolvedValue({ id: 'new-1' })
      prismaMock.contact.findUnique.mockResolvedValue({ id: 'new-1' })

      await postContact(body)
      expect(prismaMock.contact.create.mock.calls[0]![0].data).not.toHaveProperty('randevuDocumentNumber')

      vi.mocked(isWorkspaceModuleEnabled).mockResolvedValueOnce(true)
      await postContact(body)
      expect(isWorkspaceModuleEnabled).toHaveBeenLastCalledWith('ws-1', 'tr_residence')
      expect(prismaMock.contact.create.mock.calls[1]![0].data).toMatchObject({
        randevuRegistrationNumber: '2026-11-0000001',
        randevuDocumentNumber: 'AB1234567',
      })

      vi.mocked(isWorkspaceModuleEnabled).mockResolvedValueOnce(true)
      await postContact(body, { id: 'old-1', ownerId: 'user-1', name: 'Ali', serviceTypeId: 'service-1', randevuDocumentNumber: 'ESKI' })
      expect(prismaMock.contact.update).toHaveBeenCalledWith({
        where: { id: 'old-1', workspaceId: 'ws-1' },
        data: { randevuRegistrationNumber: '2026-11-0000001' },
      })
    })

    it('does not overwrite custom fields the matched contact already has', async () => {
      const { upsertCustomFieldValues } = await import('@/lib/server/custom-fields')
      prismaMock.customFieldValue.findMany.mockResolvedValue([{ fieldId: 'filled' }])
      prismaMock.contact.findFirst.mockResolvedValue({ id: 'existing-3', name: 'Existing' })

      const response = await postContact(
        {
          phone: '+998901234567',
          customFields: [
            { fieldId: 'filled', value: 'new' },
            { fieldId: 'empty', value: 'new' },
          ],
        },
        { id: 'existing-3', ownerId: 'user-1', name: 'Existing', phone: '+998901234567' }
      )

      expect(response.status).toBe(200)
      expect(upsertCustomFieldValues).toHaveBeenCalledWith(
        expect.objectContaining({ entityId: 'existing-3', values: [{ fieldId: 'empty', value: 'new' }] })
      )
    })
  })

  describe('GET /api/contacts/[id]', () => {
    it('should block access to another owner contact without contacts:view_all', async () => {
      const { getAuth } = await import('@/lib/server/auth')
      const { prisma } = await import('@/lib/server/db')
      const { canAccessEntity } = await import('@/lib/server/permissions')

      const mockAuth: MockAuthContext = {
        user: { id: 'user-1', email: 'test@test.com', name: 'Test' },
        workspace: { id: 'ws-1', name: 'Workspace' },
        membership: { role: 'custom', workspaceId: 'ws-1', userId: 'user-1' },
        session: { id: 'sess-1', userId: 'user-1', workspaceId: 'ws-1' },
      }
      vi.mocked(getAuth).mockResolvedValue(mockAuth as ReturnType<typeof getAuth> extends Promise<infer T> ? T : never)
      vi.mocked(canAccessEntity).mockResolvedValue(false)
      vi.mocked(prisma.contact.findFirst).mockResolvedValue({
        id: 'contact-2',
        name: 'Other Contact',
        ownerId: 'user-2',
        workspaceId: 'ws-1',
        deletedAt: null,
        identities: [],
        owner: null,
        leadSource: null,
        serviceType: null,
        university: null,
        faculty: null,
        program: null,
      } as never)
      vi.mocked(prisma.customFieldValue.findMany).mockResolvedValue([])

      const req = new NextRequest('http://localhost:3000/api/contacts/contact-2')
      const { GET } = await import('@/app/api/contacts/[id]/route')
      const response = await GET(req, { params: Promise.resolve({ id: 'contact-2' }) })

      expect(response.status).toBe(403)
    })
  })

  describe('PATCH /api/contacts/[id]', () => {
    const existing = {
      id: 'contact-1',
      workspaceId: 'ws-1',
      name: 'Ali Valiyev',
      email: 'old@test.com',
      phone: '+998901234567',
      ownerId: 'user-1',
      leadSourceId: null,
      serviceTypeId: null,
      deletedAt: null,
    }

    async function patchContact(body: unknown, contact: Record<string, unknown> = existing) {
      const { getAuth } = await import('@/lib/server/auth')
      const { canAccessEntity, hasPermissionForAuth } = await import('@/lib/server/permissions')
      vi.mocked(getAuth).mockResolvedValue({
        user: { id: 'user-1', email: 'test@test.com', name: 'Test' },
        workspace: { id: 'ws-1', name: 'Workspace' },
        membership: { role: 'admin', workspaceId: 'ws-1', userId: 'user-1' },
        session: { id: 'sess-1', userId: 'user-1', workspaceId: 'ws-1' },
      } as never)
      vi.mocked(canAccessEntity).mockResolvedValue(true)
      vi.mocked(hasPermissionForAuth).mockResolvedValue(true)
      prismaMock.contact.findFirst.mockResolvedValue(contact)
      prismaMock.customFieldValue.findMany.mockResolvedValue([])

      const { PATCH } = await import('@/app/api/contacts/[id]/route')
      return PATCH(
        new NextRequest('http://localhost:3000/api/contacts/contact-1', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
        { params: Promise.resolve({ id: 'contact-1' }) }
      )
    }

    it('saves a contact without a lead source and clears email and phone sent as null', async () => {
      const response = await patchContact({ name: 'Ali', email: null, phone: null, ownerId: 'user-1', leadSourceId: null })

      expect(response.status).toBe(200)
      expect(prismaMock.contact.update).toHaveBeenCalledWith({
        where: { id: 'contact-1', workspaceId: 'ws-1' },
        data: { name: 'Ali', email: null, phone: null, leadSourceId: null },
      })
    })

    it('never selects the full owner row for the response', async () => {
      await patchContact({ name: 'Ali' })

      expect(prismaMock.contact.findFirst).toHaveBeenLastCalledWith(
        expect.objectContaining({
          include: expect.objectContaining({
            owner: { select: { id: true, name: true, email: true, avatarUrl: true } },
          }),
        })
      )
    })

    it('rejects a phone without digits instead of erasing the stored one', async () => {
      const { normalizePhone } = await import('@/lib/server/contacts')
      vi.mocked(normalizePhone).mockReturnValueOnce(null)

      const response = await patchContact({ phone: 'abc' })

      expect(response.status).toBe(400)
      expect(prismaMock.contact.update).not.toHaveBeenCalled()
    })

    it('keeps an unchanged owner who left the workspace but rejects assigning such a user', async () => {
      prismaMock.workspaceMember.findUnique.mockResolvedValue(null)

      const unchanged = await patchContact({ name: 'Ali', ownerId: 'left-user' }, { ...existing, ownerId: 'left-user' })
      expect(unchanged.status).toBe(200)

      const assigned = await patchContact({ name: 'Ali', ownerId: 'left-user' })
      expect(assigned.status).toBe(400)
    })

    it('keeps an unchanged lead source that was deleted', async () => {
      const { getLeadSourceByIdOrSlug } = await import('@/lib/server/lead-sources')
      vi.mocked(getLeadSourceByIdOrSlug).mockResolvedValue(null)

      const response = await patchContact({ name: 'Ali', leadSourceId: 'src-1' }, { ...existing, leadSourceId: 'src-1' })

      expect(response.status).toBe(200)
      expect(prismaMock.contact.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { name: 'Ali', leadSourceId: 'src-1' } })
      )
    })

    it('rejects a phone with letters but ignores an unchanged bad one', async () => {
      const changed = await patchContact({ phone: '90abc' })
      expect(changed.status).toBe(400)
      expect(prismaMock.contact.update).not.toHaveBeenCalled()

      const unchanged = await patchContact({ name: 'Ali', phone: '12' }, { ...existing, phone: '12' })
      expect(unchanged.status).toBe(200)
      expect(prismaMock.contact.update).toHaveBeenCalledWith(expect.objectContaining({ data: { name: 'Ali' } }))
    })

    it('does not let an employee without edit_all drop the owner', async () => {
      await patchContact({ name: 'Ali' })
      prismaMock.contact.update.mockClear()
      const { hasPermissionForAuth } = await import('@/lib/server/permissions')
      vi.mocked(hasPermissionForAuth).mockResolvedValue(false)

      const { PATCH } = await import('@/app/api/contacts/[id]/route')
      const response = await PATCH(
        new NextRequest('http://localhost:3000/api/contacts/contact-1', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ownerId: null }),
        }),
        { params: Promise.resolve({ id: 'contact-1' }) }
      )

      expect(response.status).toBe(403)
      expect(prismaMock.contact.update).not.toHaveBeenCalled()
    })

    it('saves columns, audit and custom fields in one transaction and logs the changed fields', async () => {
      const { upsertCustomFieldValues } = await import('@/lib/server/custom-fields')
      const { createAuditLog } = await import('@/lib/server/audit-logger')
      const { recordTimelineEvent } = await import('@/lib/server/events')

      const response = await patchContact({
        name: 'Vali',
        email: 'old@test.com',
        customFields: [{ fieldId: 'f1', value: 'x' }],
      })

      expect(response.status).toBe(200)
      expect(prismaMock.$transaction).toHaveBeenCalledTimes(1)
      expect(upsertCustomFieldValues).toHaveBeenCalledWith(expect.objectContaining({ db: prismaMock }))
      expect(createAuditLog).toHaveBeenCalledWith(expect.anything(), { db: prismaMock, strict: true })
      expect(recordTimelineEvent).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'contact.updated', entityId: 'contact-1', payload: { fields: ['name'] } })
      )
    })

    it('records nothing on the timeline when nothing changed', async () => {
      const { recordTimelineEvent } = await import('@/lib/server/events')
      await patchContact({ name: 'Ali Valiyev', email: 'old@test.com' })
      expect(recordTimelineEvent).not.toHaveBeenCalled()
    })

    it('mentions custom fields on the timeline only when a resent value really changed', async () => {
      const { recordTimelineEvent } = await import('@/lib/server/events')
      const { upsertCustomFieldValues } = await import('@/lib/server/custom-fields')
      const resend = { name: 'Ali Valiyev', customFields: [{ fieldId: 'f1', value: 'x' }] }

      await patchContact(resend)
      expect(recordTimelineEvent).not.toHaveBeenCalled()

      vi.mocked(upsertCustomFieldValues).mockImplementationOnce(async () => {
        prismaMock.customFieldValue.findMany.mockResolvedValue([{ fieldId: 'f1', valueString: 'x' }])
      })
      await patchContact(resend)
      expect(recordTimelineEvent).toHaveBeenCalledWith(
        expect.objectContaining({ payload: { fields: ['customFields'] } })
      )
    })

    it('returns 409 when the database reports a duplicate phone or email', async () => {
      prismaMock.contact.update.mockRejectedValueOnce(
        new PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: 'test' })
      )

      const response = await patchContact({ phone: '+998907654321' })

      expect(response.status).toBe(409)
    })
  })
})
