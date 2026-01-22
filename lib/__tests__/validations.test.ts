import { describe, it, expect } from 'vitest'
import {
  emailSchema,
  phoneSchema,
  dateRangeSchema,
  sortSchema,
  loginSchema,
  taskCreateSchema,
  contactCreateSchema,
  dealCreateSchema,
  paginationSchema,
  contactSearchSchema,
  leadSearchSchema,
  validateBody,
  validateQuery,
} from '../validations/schemas'

describe('Validation Schemas', () => {
  describe('emailSchema', () => {
    it('should validate correct emails', () => {
      expect(() => emailSchema.parse('user@example.com')).not.toThrow()
      expect(() => emailSchema.parse('test.email+tag@domain.co.uk')).not.toThrow()
    })

    it('should reject invalid emails', () => {
      expect(() => emailSchema.parse('invalid-email')).toThrow()
      expect(() => emailSchema.parse('@domain.com')).toThrow()
      expect(() => emailSchema.parse('user@')).toThrow()
      expect(() => emailSchema.parse('')).toThrow()
    })

    it('should limit email length', () => {
      const longEmail = 'a'.repeat(250) + '@example.com'
      expect(() => emailSchema.parse(longEmail)).toThrow()
    })
  })

  describe('phoneSchema', () => {
    it('should validate correct phone numbers', () => {
      expect(() => phoneSchema.parse('+998901234567')).not.toThrow()
      expect(() => phoneSchema.parse('998901234567')).not.toThrow()
      expect(() => phoneSchema.parse('+1-555-123-4567')).not.toThrow()
    })

    it('should reject invalid phone numbers', () => {
      expect(() => phoneSchema.parse('abc')).toThrow()
      expect(() => phoneSchema.parse('123')).toThrow() // too short
      expect(() => phoneSchema.parse('1'.repeat(21))).toThrow() // too long
    })
  })

  describe('dateRangeSchema', () => {
    it('should validate correct date ranges', () => {
      const validRange = {
        startDate: new Date('2023-01-01'),
        endDate: new Date('2023-12-31'),
      }
      expect(() => dateRangeSchema.parse(validRange)).not.toThrow()
    })

    it('should reject invalid date ranges', () => {
      const invalidRange = {
        startDate: new Date('2023-12-31'),
        endDate: new Date('2023-01-01'), // start > end
      }
      expect(() => dateRangeSchema.parse(invalidRange)).toThrow()
    })

    it('should allow optional dates', () => {
      expect(() => dateRangeSchema.parse({})).not.toThrow()
      expect(() => dateRangeSchema.parse({ startDate: new Date() })).not.toThrow()
      expect(() => dateRangeSchema.parse({ endDate: new Date() })).not.toThrow()
    })
  })

  describe('sortSchema', () => {
    it('should validate correct sort options', () => {
      expect(() => sortSchema.parse({ sortBy: 'name', sortOrder: 'asc' })).not.toThrow()
      expect(() => sortSchema.parse({ sortOrder: 'desc' })).not.toThrow()
    })

    it('should default to desc order', () => {
      const result = sortSchema.parse({ sortBy: 'createdAt' })
      expect(result.sortOrder).toBe('desc')
    })

    it('should reject invalid sort orders', () => {
      expect(() => sortSchema.parse({ sortOrder: 'invalid' })).toThrow()
    })
  })

  describe('loginSchema', () => {
    it('should validate correct login data', () => {
      const validLogin = {
        email: 'user@example.com',
        password: 'password123',
      }
      expect(() => loginSchema.parse(validLogin)).not.toThrow()
    })

    it('should reject short passwords', () => {
      const shortPassword = {
        email: 'user@example.com',
        password: '123',
      }
      expect(() => loginSchema.parse(shortPassword)).toThrow()
    })

    it('should reject invalid emails', () => {
      const invalidEmail = {
        email: 'invalid-email',
        password: 'password123',
      }
      expect(() => loginSchema.parse(invalidEmail)).toThrow()
    })
  })

  describe('taskCreateSchema', () => {
    it('should validate correct task data', () => {
      const validTask = {
        title: 'Test Task',
        description: 'Task description',
        dueAt: new Date(),
        priority: 'HIGH',
        dealId: 'deal-123',
      }
      expect(() => taskCreateSchema.parse(validTask)).not.toThrow()
    })

    it('should require title', () => {
      const noTitle = {
        description: 'Task description',
      }
      expect(() => taskCreateSchema.parse(noTitle)).toThrow()
    })

    it('should validate title length', () => {
      const longTitle = {
        title: 'a'.repeat(501), // over 500 chars
      }
      expect(() => taskCreateSchema.parse(longTitle)).toThrow()
    })

    it('should validate description length', () => {
      const longDesc = {
        title: 'Test Task',
        description: 'a'.repeat(5001), // over 5000 chars
      }
      expect(() => taskCreateSchema.parse(longDesc)).toThrow()
    })
  })

  describe('contactCreateSchema', () => {
    it('should validate correct contact data', () => {
      const validContact = {
        name: 'John Doe',
        email: 'john@example.com',
        phone: '+998901234567',
        leadSource: 'website',
      }
      expect(() => contactCreateSchema.parse(validContact)).not.toThrow()
    })

    it('should allow optional fields', () => {
      const minimalContact = {
        name: 'John Doe',
      }
      expect(() => contactCreateSchema.parse(minimalContact)).not.toThrow()
    })

    it('should validate email format when provided', () => {
      const invalidEmail = {
        name: 'John Doe',
        email: 'invalid-email',
      }
      expect(() => contactCreateSchema.parse(invalidEmail)).toThrow()
    })
  })

  describe('dealCreateSchema', () => {
    it('should validate correct deal data', () => {
      const validDeal = {
        title: 'New Deal',
        pipelineId: 'pipeline-123',
        stageId: 'stage-456',
        valueCents: 50000,
        currency: 'USD',
      }
      expect(() => dealCreateSchema.parse(validDeal)).not.toThrow()
    })

    it('should require title, pipelineId, and stageId', () => {
      const missingFields = {
        valueCents: 50000,
      }
      expect(() => dealCreateSchema.parse(missingFields)).toThrow()
    })

    it('should validate currency length', () => {
      const longCurrency = {
        title: 'New Deal',
        pipelineId: 'pipeline-123',
        stageId: 'stage-456',
        currency: 'VERYLONGCURRENCYCODE',
      }
      expect(() => dealCreateSchema.parse(longCurrency)).toThrow()
    })
  })

  describe('paginationSchema', () => {
    it('should validate correct pagination', () => {
      expect(() => paginationSchema.parse({ page: 1, limit: 20 })).not.toThrow()
      expect(() => paginationSchema.parse({ page: 5, limit: 100 })).not.toThrow()
    })

    it('should set defaults', () => {
      const result = paginationSchema.parse({})
      expect(result.page).toBe(1)
      expect(result.limit).toBe(50)
    })

    it('should reject invalid page numbers', () => {
      expect(() => paginationSchema.parse({ page: 0 })).toThrow()
      expect(() => paginationSchema.parse({ page: -1 })).toThrow()
    })

    it('should reject invalid limits', () => {
      expect(() => paginationSchema.parse({ limit: 0 })).toThrow()
      expect(() => paginationSchema.parse({ limit: 201 })).toThrow() // over max
    })
  })

  describe('contactSearchSchema', () => {
    it('should validate correct search params', () => {
      const validSearch = {
        q: 'john',
        includeArchived: true,
        page: 1,
        limit: 20,
        leadSource: 'website',
        ownerId: 'user-123',
        cursor: 'contact-456',
      }
      expect(() => contactSearchSchema.parse(validSearch)).not.toThrow()
    })

    it('should default includeArchived to false', () => {
      const result = contactSearchSchema.parse({})
      expect(result.includeArchived).toBe(false)
    })
  })

  describe('leadSearchSchema', () => {
    it('should validate correct lead search', () => {
      const validSearch = {
        q: 'test lead',
        status: 'QUALIFIED',
        leadSourceId: 'source-123',
        ownerId: 'user-456',
        page: 1,
        limit: 25,
      }
      expect(() => leadSearchSchema.parse(validSearch)).not.toThrow()
    })
  })

  describe('validateBody', () => {
    it('should return success for valid data', () => {
      const result = validateBody(emailSchema, 'user@example.com')
      expect(result.success).toBe(true)
      if (result.success) {
        expect(result.data).toBe('user@example.com')
      }
    })

    it('should return error for invalid data', () => {
      const result = validateBody(emailSchema, 'invalid-email')
      expect(result.success).toBe(false)
      if (!result.success) {
        expect(result.error).toBeDefined()
      }
    })
  })

  describe('validateQuery', () => {
    it('should parse URLSearchParams correctly', () => {
      const params = new URLSearchParams('page=2&limit=30&q=test')
      const result = validateQuery(paginationSchema, params)
      expect(result.success).toBe(true)
      if (result.success) {
        expect(result.data.page).toBe(2)
        expect(result.data.limit).toBe(30)
      }
    })

    it('should handle empty search params', () => {
      const params = new URLSearchParams()
      const result = validateQuery(paginationSchema, params)
      expect(result.success).toBe(true)
    })
  })
})