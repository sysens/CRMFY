import { describe, it, expect, vi, beforeEach } from 'vitest'
import { prisma } from '@/lib/server/db'
import {
  findContacts,
  findCustomFieldValues,
  findContactById,
  findContactByEmail,
  findContactByPhone,
  createContact,
  updateContact,
  deleteContact,
  archiveContact,
} from '../server/services/contact/contact.repository'
import {
  normalizeEmail,
  normalizePhone,
  formatName,
} from '../server/services/contact/contact.service'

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

// Real solution: Use factory function for mocks to avoid hoisting issues
vi.mock('@/lib/server/db', () => {
  return {
    prisma: {
      contact: {
        findMany: vi.fn(),
        count: vi.fn(),
        findFirst: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
      customFieldValue: {
        findMany: vi.fn(),
      },
    },
  }
})

// Properly typed mocks
const mockPrismaContactFindMany = prisma.contact.findMany as MockFunction
const mockPrismaContactCount = prisma.contact.count as MockFunction
const mockPrismaContactFindFirst = prisma.contact.findFirst as MockFunction
const mockPrismaContactCreate = prisma.contact.create as MockFunction
const mockPrismaContactUpdate = prisma.contact.update as MockFunction
const mockPrismaContactDelete = prisma.contact.delete as MockFunction
const mockPrismaCustomFieldValueFindMany = prisma.customFieldValue.findMany as MockFunction

describe('Contact Repository', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('findContacts', () => {
    it('should find contacts with basic filters', async () => {
      const mockContacts = [
        { id: '1', name: 'John Doe', email: 'john@example.com' },
        { id: '2', name: 'Jane Smith', email: 'jane@example.com' },
      ]

      mockPrismaContactFindMany.mockResolvedValue(mockContacts)
      mockPrismaContactCount.mockResolvedValue(2)

      const result = await findContacts({
        workspaceId: 'ws-1',
        page: 1,
        limit: 10,
      })

      expect(prisma.contact.findMany).toHaveBeenCalledWith({
        where: {
          workspaceId: 'ws-1',
          deletedAt: null,
          archivedAt: null,
        },
        select: expect.any(Object),
        orderBy: { createdAt: 'desc' },
        take: 11,
      })

      expect(result.contacts).toEqual(mockContacts)
      expect(result.total).toBe(2)
      expect(result.take).toBe(10)
    })

    it('should apply search query filter', async () => {
      mockPrismaContactFindMany.mockResolvedValue([])
      mockPrismaContactCount.mockResolvedValue(0)

      await findContacts({
        workspaceId: 'ws-1',
        q: 'john',
        page: 1,
        limit: 20,
      })

      expect(prisma.contact.findMany).toHaveBeenCalledWith({
        where: expect.objectContaining({
          OR: [
            { name: { contains: 'john', mode: 'insensitive' } },
            { email: { contains: 'john', mode: 'insensitive' } },
            { phone: { contains: 'john' } },
            { identities: { some: expect.any(Object) } },
          ],
        }),
        select: expect.any(Object),
        orderBy: { createdAt: 'desc' },
        take: 21,
      })
    })

    it('should apply owner filter', async () => {
      mockPrismaContactFindMany.mockResolvedValue([])
      mockPrismaContactCount.mockResolvedValue(0)

      await findContacts({
        workspaceId: 'ws-1',
        ownerId: 'user-123',
        page: 1,
        limit: 20,
      })

      expect(prisma.contact.findMany).toHaveBeenCalledWith({
        where: expect.objectContaining({
          ownerId: 'user-123',
        }),
        select: expect.any(Object),
        orderBy: { createdAt: 'desc' },
        take: 21,
      })
    })

    it('should include archived contacts when requested', async () => {
      mockPrismaContactFindMany.mockResolvedValue([])
      mockPrismaContactCount.mockResolvedValue(0)

      await findContacts({
        workspaceId: 'ws-1',
        includeArchived: true,
        page: 1,
        limit: 20,
      })

      expect(prisma.contact.findMany).toHaveBeenCalledWith({
        where: {
          workspaceId: 'ws-1',
          deletedAt: null,
          // archivedAt filter should not be present
        },
        select: expect.any(Object),
        orderBy: { createdAt: 'desc' },
        take: 21,
      })
    })

    it('should handle cursor pagination', async () => {
      mockPrismaContactFindMany.mockResolvedValue([])
      mockPrismaContactCount.mockResolvedValue(0)

      await findContacts({
        workspaceId: 'ws-1',
        cursor: 'contact-123',
        page: 1,
        limit: 20,
      })

      expect(prisma.contact.findMany).toHaveBeenCalledWith({
        where: expect.any(Object),
        select: expect.any(Object),
        orderBy: { createdAt: 'desc' },
        take: 21,
        cursor: { id: 'contact-123' },
        skip: 1,
      })
    })

    it('should limit take to maximum of 100', async () => {
      mockPrismaContactFindMany.mockResolvedValue([])
      mockPrismaContactCount.mockResolvedValue(0)

      await findContacts({
        workspaceId: 'ws-1',
        page: 1,
        limit: 200, // Over limit
      })

      expect(prisma.contact.findMany).toHaveBeenCalledWith({
        where: expect.any(Object),
        select: expect.any(Object),
        orderBy: { createdAt: 'desc' },
        take: 101, // Should be limited to 100 + 1
      })
    })
  })

  describe('findCustomFieldValues', () => {
    it('should find custom field values for contacts', async () => {
      const mockValues = [
        {
          id: 'cfv-1',
          entityId: 'contact-1',
          fieldId: 'field-1',
          valueString: 'test value',
          field: { id: 'field-1', key: 'test', label: 'Test Field', type: 'text' },
        },
      ]

      mockPrismaCustomFieldValueFindMany.mockResolvedValue(mockValues)

      const result = await findCustomFieldValues('ws-1', ['contact-1', 'contact-2'])

      expect(prisma.customFieldValue.findMany).toHaveBeenCalledWith({
        where: {
          entityType: 'contact',
          entityId: { in: ['contact-1', 'contact-2'] },
          workspaceId: 'ws-1',
        },
        select: expect.any(Object),
      })

      expect(result).toEqual(mockValues)
    })

    it('should handle empty contact IDs array', async () => {
      mockPrismaCustomFieldValueFindMany.mockResolvedValue([])

      const result = await findCustomFieldValues('ws-1', [])

      expect(prisma.customFieldValue.findMany).toHaveBeenCalledWith({
        where: {
          entityType: 'contact',
          entityId: { in: [] },
          workspaceId: 'ws-1',
        },
        select: expect.any(Object),
      })

      expect(result).toEqual([])
    })
  })

  describe('findContactById', () => {
    it('should find contact by ID and workspace', async () => {
      const mockContact = {
        id: 'contact-1',
        name: 'John Doe',
        workspaceId: 'ws-1',
        owner: { id: 'user-1', name: 'Owner' },
        leadSource: { id: 'ls-1', name: 'Website' },
        identities: [],
      }

      mockPrismaContactFindFirst.mockResolvedValue(mockContact)

      const result = await findContactById('contact-1', 'ws-1')

      expect(prisma.contact.findFirst).toHaveBeenCalledWith({
        where: { id: 'contact-1', workspaceId: 'ws-1', deletedAt: null },
        include: expect.any(Object),
      })

      expect(result).toEqual(mockContact)
    })

    it('should return null for non-existent contact', async () => {
      mockPrismaContactFindFirst.mockResolvedValue(null)

      const result = await findContactById('non-existent', 'ws-1')

      expect(result).toBeNull()
    })
  })

  describe('findContactByEmail', () => {
    it('should find contact by email', async () => {
      const mockContact = { id: 'contact-1', email: 'john@example.com' }

      mockPrismaContactFindFirst.mockResolvedValue(mockContact)

      const result = await findContactByEmail('ws-1', 'john@example.com')

      expect(prisma.contact.findFirst).toHaveBeenCalledWith({
        where: {
          workspaceId: 'ws-1',
          email: 'john@example.com',
          deletedAt: null,
        },
      })

      expect(result).toEqual(mockContact)
    })

    it('should exclude specific contact ID', async () => {
      mockPrismaContactFindFirst.mockResolvedValue(null)

      await findContactByEmail('ws-1', 'john@example.com', 'contact-to-exclude')

      expect(prisma.contact.findFirst).toHaveBeenCalledWith({
        where: {
          workspaceId: 'ws-1',
          email: 'john@example.com',
          deletedAt: null,
          NOT: { id: 'contact-to-exclude' },
        },
      })
    })
  })

  describe('findContactByPhone', () => {
    it('should find contact by phone', async () => {
      const mockContact = { id: 'contact-1', phone: '+998901234567' }

      mockPrismaContactFindFirst.mockResolvedValue(mockContact)

      const result = await findContactByPhone('ws-1', '+998901234567')

      expect(prisma.contact.findFirst).toHaveBeenCalledWith({
        where: {
          workspaceId: 'ws-1',
          phone: '+998901234567',
          deletedAt: null,
        },
      })

      expect(result).toEqual(mockContact)
    })

    it('should exclude specific contact ID', async () => {
      mockPrismaContactFindFirst.mockResolvedValue(null)

      await findContactByPhone('ws-1', '+998901234567', 'contact-to-exclude')

      expect(prisma.contact.findFirst).toHaveBeenCalledWith({
        where: {
          workspaceId: 'ws-1',
          phone: '+998901234567',
          deletedAt: null,
          NOT: { id: 'contact-to-exclude' },
        },
      })
    })
  })

  describe('createContact', () => {
    it('should create a new contact', async () => {
      const contactData = {
        name: 'John Doe',
        email: 'john@example.com',
        phone: '+998901234567',
        workspaceId: 'ws-1',
      }

      const mockCreatedContact = { id: 'contact-new', ...contactData }

      mockPrismaContactCreate.mockResolvedValue(mockCreatedContact)

      const result = await createContact(contactData)

      expect(prisma.contact.create).toHaveBeenCalledWith({
        data: contactData,
        include: expect.any(Object),
      })

      expect(result).toEqual(mockCreatedContact)
    })
  })

  describe('updateContact', () => {
    it('should update contact', async () => {
      const updateData = { name: 'Jane Doe' }
      const mockUpdatedContact = { id: 'contact-1', name: 'Jane Doe' }

      mockPrismaContactUpdate.mockResolvedValue(mockUpdatedContact)

      const result = await updateContact('contact-1', 'ws-1', updateData)

      expect(prisma.contact.update).toHaveBeenCalledWith({
        where: { id: 'contact-1', workspaceId: 'ws-1' },
        data: updateData,
        include: expect.any(Object),
      })

      expect(result).toEqual(mockUpdatedContact)
    })
  })

  describe('deleteContact', () => {
    it('should delete contact', async () => {
      mockPrismaContactDelete.mockResolvedValue({ id: 'contact-1' })

      await deleteContact('contact-1', 'ws-1')

      expect(prisma.contact.delete).toHaveBeenCalledWith({
        where: { id: 'contact-1', workspaceId: 'ws-1' },
      })
    })
  })

  describe('archiveContact', () => {
    it('should archive contact', async () => {
      const mockArchivedContact = { id: 'contact-1', archivedAt: new Date() }

      mockPrismaContactUpdate.mockResolvedValue(mockArchivedContact)

      const result = await archiveContact('contact-1', 'ws-1')

      expect(prisma.contact.update).toHaveBeenCalledWith({
        where: { id: 'contact-1', workspaceId: 'ws-1' },
        data: { archivedAt: expect.any(Date) },
      })

      expect(result).toEqual(mockArchivedContact)
    })
  })
})

describe('Contact Service Helpers', () => {
  describe('normalizeEmail', () => {
    it('should convert email to lowercase and trim', () => {
      expect(normalizeEmail('  TEST@EXAMPLE.COM  ')).toBe('test@example.com')
      expect(normalizeEmail('User@Domain.Com')).toBe('user@domain.com')
    })

    it('should return null for null/undefined input', () => {
      expect(normalizeEmail(null)).toBeNull()
      expect(normalizeEmail(undefined)).toBeNull()
    })

    it('should handle empty string', () => {
      expect(normalizeEmail('')).toBeNull()
    })
  })

  describe('normalizePhone', () => {
    it('should format phone numbers with country code', () => {
      expect(normalizePhone('998901234567')).toBe('+998901234567')
      expect(normalizePhone('+998901234567')).toBe('+998901234567')
      expect(normalizePhone('998 90 123 45 67')).toBe('+998901234567')
    })

    it('should return null for invalid input', () => {
      expect(normalizePhone(null)).toBeNull()
      expect(normalizePhone('')).toBeNull()
      expect(normalizePhone('abc')).toBeNull()
    })
  })

  describe('formatName', () => {
    it('should capitalize only words typed in lowercase', () => {
      expect(formatName('john doe')).toBe('John Doe')
      expect(formatName('Abdul-Aziz McDonald')).toBe('Abdul-Aziz McDonald')
      expect(formatName('OOO TEXNO servis')).toBe('OOO TEXNO Servis')
    })

    it('should handle single names', () => {
      expect(formatName('john')).toBe('John')
    })

    it('should handle multiple spaces', () => {
      expect(formatName('john   doe')).toBe('John Doe')
    })

    it('should return null for null/undefined input', () => {
      expect(formatName(null)).toBeNull()
      expect(formatName(undefined)).toBeNull()
      expect(formatName('')).toBeNull()
    })
  })
})
