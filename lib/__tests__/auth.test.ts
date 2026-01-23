import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../server/redis', () => ({
  redis: {
    get: vi.fn(),
    set: vi.fn(),
    del: vi.fn(),
    expire: vi.fn(),
    sadd: vi.fn(),
    smembers: vi.fn(),
    srem: vi.fn(),
  }
}))

vi.mock('../server/db', () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
    },
    workspaceMember: {
      findUnique: vi.fn(),
    },
  }
}))

import { 
  hashPassword, 
  verifyPassword, 
  hashToken, 
  createResetToken,
  sessionExpiry,
  validatePasswordStrength,
  ROLE_RANK
} from '../server/auth'

describe('Auth Module', () => {
  describe('hashPassword', () => {
    it('should hash a password', async () => {
      const password = 'testPassword123'
      const hash = await hashPassword(password)
      
      expect(hash).toBeDefined()
      expect(hash).not.toBe(password)
      expect(hash.length).toBeGreaterThan(0)
    })

    it('should produce different hashes for same password', async () => {
      const password = 'testPassword123'
      const hash1 = await hashPassword(password)
      const hash2 = await hashPassword(password)
      
      expect(hash1).not.toBe(hash2)
    })
  })

  describe('verifyPassword', () => {
    it('should verify correct password', async () => {
      const password = 'testPassword123'
      const hash = await hashPassword(password)
      
      const isValid = await verifyPassword(password, hash)
      expect(isValid).toBe(true)
    })

    it('should reject incorrect password', async () => {
      const password = 'testPassword123'
      const hash = await hashPassword(password)
      
      const isValid = await verifyPassword('wrongPassword', hash)
      expect(isValid).toBe(false)
    })
  })

  describe('hashToken', () => {
    beforeEach(() => {
      process.env.SESSION_SECRET = 'test-secret-key'
    })

    it('should hash a token', () => {
      const token = 'test-token-123'
      const hash = hashToken(token)
      
      expect(hash).toBeDefined()
      expect(hash).not.toBe(token)
      expect(hash.length).toBe(64)
    })

    it('should produce same hash for same token', () => {
      const token = 'test-token-123'
      const hash1 = hashToken(token)
      const hash2 = hashToken(token)
      
      expect(hash1).toBe(hash2)
    })

    it('should produce different hashes for different tokens', () => {
      const hash1 = hashToken('token1')
      const hash2 = hashToken('token2')
      
      expect(hash1).not.toBe(hash2)
    })
  })

  describe('createResetToken', () => {
    beforeEach(() => {
      process.env.SESSION_SECRET = 'test-secret-key'
    })

    it('should create a reset token with default TTL', () => {
      const { token, tokenHash, expiresAt } = createResetToken()
      
      expect(token).toBeDefined()
      expect(token.length).toBe(64)
      expect(tokenHash).toBeDefined()
      expect(expiresAt).toBeInstanceOf(Date)
      expect(expiresAt.getTime()).toBeGreaterThan(Date.now())
    })

    it('should create a reset token with custom TTL', () => {
      const ttlMinutes = 30
      const { expiresAt } = createResetToken(ttlMinutes)
      
      const expectedExpiry = Date.now() + ttlMinutes * 60 * 1000
      expect(expiresAt.getTime()).toBeCloseTo(expectedExpiry, -3)
    })
  })

  describe('sessionExpiry', () => {
    it('should return date 1 day ahead by default', () => {
      const expiry = sessionExpiry()
      const expected = new Date()
      expected.setDate(expected.getDate() + 1)
      
      expect(expiry.getDate()).toBe(expected.getDate())
    })

    it('should return date N days ahead', () => {
      const days = 7
      const expiry = sessionExpiry(days)
      const expected = new Date()
      expected.setDate(expected.getDate() + days)
      
      expect(expiry.getDate()).toBe(expected.getDate())
    })
  })

  describe('validatePasswordStrength', () => {
    it('should accept valid password', () => {
      const result = validatePasswordStrength('ValidPass123!')
      
      expect(result.valid).toBe(true)
      expect(result.errors).toHaveLength(0)
    })

    it('should reject short password', () => {
      const result = validatePasswordStrength('short')
      
      expect(result.valid).toBe(false)
      expect(result.errors.length).toBeGreaterThan(0)
    })

    it('should reject too long password', () => {
      const longPassword = 'a'.repeat(150)
      const result = validatePasswordStrength(longPassword)
      
      expect(result.valid).toBe(false)
      expect(result.errors.length).toBeGreaterThan(0)
    })
  })

  describe('ROLE_RANK', () => {
    it('should have correct role hierarchy', () => {
      expect(ROLE_RANK.agent).toBeLessThan(ROLE_RANK.manager)
      expect(ROLE_RANK.manager).toBeLessThan(ROLE_RANK.admin)
    })
  })
})
