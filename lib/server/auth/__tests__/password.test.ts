import bcrypt from 'bcryptjs'
import crypto from 'crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  createResetToken,
  generateToken,
  hashPassword,
  hashToken,
  sessionExpiry,
  validatePasswordStrength,
  verifyPassword,
} from '@/lib/server/auth/password'

const NOW = new Date('2026-03-01T12:00:00.000Z')

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('password hashing', () => {
  it('verifies only the password that was hashed', async () => {
    const hash = await hashPassword('test-password')

    expect(bcrypt.getRounds(hash)).toBe(10)
    expect(await verifyPassword('test-password', hash)).toBe(true)
    expect(await verifyPassword('test-passworD', hash)).toBe(false)
    expect(await verifyPassword('', hash)).toBe(false)
  })
})

describe('getDummyPasswordHash', () => {
  // Kesh modul ichida turadi, shuning uchun har testda modul qaytadan yuklanadi.
  const loadFresh = async () => {
    vi.resetModules()
    return (await import('@/lib/server/auth/password')).getDummyPasswordHash
  }

  it('computes one full-cost hash and reuses it', async () => {
    const hashSpy = vi.spyOn(bcrypt, 'hash')
    const getDummyPasswordHash = await loadFresh()

    const [first, second] = await Promise.all([getDummyPasswordHash(), getDummyPasswordHash()])

    expect(first).toHaveLength(60)
    expect(bcrypt.getRounds(first)).toBe(10)
    expect(second).toBe(first)
    expect(hashSpy).toHaveBeenCalledTimes(1)
  })

  it('does not cache a failure', async () => {
    vi.spyOn(bcrypt, 'hash').mockImplementationOnce(() => Promise.reject(new Error('hash failed')))
    const getDummyPasswordHash = await loadFresh()

    await expect(getDummyPasswordHash()).rejects.toThrow('hash failed')
    expect(await getDummyPasswordHash()).toHaveLength(60)
  })
})

describe('tokens', () => {
  it('hashes a token together with the server secret', () => {
    vi.stubEnv('SESSION_SECRET', 'test-secret')
    const expected = crypto.createHash('sha256').update('token-1test-secret').digest('hex')
    expect(hashToken('token-1')).toBe(expected)

    vi.stubEnv('SESSION_SECRET', 'other-secret')
    expect(hashToken('token-1')).not.toBe(expected)
  })

  it('refuses to hash without SESSION_SECRET', () => {
    vi.stubEnv('SESSION_SECRET', '')

    expect(() => hashToken('token-1')).toThrow('SESSION_SECRET environment variable must be set')
    expect(() => createResetToken()).toThrow('SESSION_SECRET environment variable must be set')
  })

  it.each([
    { byteLength: undefined, hexLength: 64 },
    { byteLength: 16, hexLength: 32 },
  ])('generates $hexLength random hex characters', ({ byteLength, hexLength }) => {
    const token = generateToken(byteLength)

    expect(token).toMatch(/^[a-f0-9]+$/)
    expect(token).toHaveLength(hexLength)
    expect(generateToken(byteLength)).not.toBe(token)
  })

  it.each([
    { ttlMinutes: undefined, expiresAt: '2026-03-01T13:00:00.000Z' },
    { ttlMinutes: 15, expiresAt: '2026-03-01T12:15:00.000Z' },
  ])('creates a reset token that lives until $expiresAt', ({ ttlMinutes, expiresAt }) => {
    vi.useFakeTimers({ now: NOW })

    const reset = createResetToken(ttlMinutes)

    expect(reset.expiresAt.toISOString()).toBe(expiresAt)
    expect(reset.tokenHash).toBe(hashToken(reset.token))
    expect(reset.tokenHash).not.toBe(reset.token)
  })

  it.each([
    { days: undefined, expected: 30 },
    { days: 7, expected: 7 },
  ])('sets the session expiry $expected days ahead', ({ days, expected }) => {
    vi.useFakeTimers({ now: NOW })
    const target = new Date(NOW)
    target.setDate(target.getDate() + expected)

    expect(sessionExpiry(days)).toEqual(target)
  })
})

describe('validatePasswordStrength', () => {
  const TOO_SHORT = "Parol kamida 12 ta belgidan iborat bo'lishi kerak"
  const TOO_LONG = "Parol juda uzun: ko'pi bilan 72 ta lotin harfi, raqam yoki belgi"
  const NO_UPPERCASE = "Parol kamida bitta katta harf (A-Z) bo'lishi kerak"
  const NO_LOWERCASE = "Parol kamida bitta kichik harf (a-z) bo'lishi kerak"
  const NO_DIGIT = "Parol kamida bitta raqam (0-9) bo'lishi kerak"
  const NO_SPECIAL = "Parol kamida bitta maxsus belgi (!@#$%^&* va h.k.) bo'lishi kerak"
  const COMMON = 'Bu parol juda oddiy va xavfsiz emas. Boshqa parol tanlang'

  it.each([
    { name: '12 characters', password: 'Aa1!' + 'x'.repeat(8), errors: [] },
    { name: '72 bytes', password: 'Aa1!' + 'x'.repeat(68), errors: [] },
    { name: '11 characters', password: 'Aa1!' + 'x'.repeat(7), errors: [TOO_SHORT] },
    { name: '73 bytes', password: 'Aa1!' + 'x'.repeat(69), errors: [TOO_LONG] },
    { name: '39 characters that take 74 bytes', password: 'Aa1!' + 'ш'.repeat(35), errors: [TOO_LONG] },
    { name: 'no uppercase letter', password: 'a1!' + 'x'.repeat(9), errors: [NO_UPPERCASE] },
    { name: 'no lowercase letter', password: 'A1!' + 'X'.repeat(9), errors: [NO_LOWERCASE] },
    { name: 'no digit', password: 'Aa!' + 'x'.repeat(9), errors: [NO_DIGIT] },
    { name: 'no special character', password: 'Aa1' + 'x'.repeat(9), errors: [NO_SPECIAL] },
    { name: 'a common password in another case', password: 'PassW0rd', errors: [TOO_SHORT, NO_SPECIAL, COMMON] },
    { name: 'nothing', password: '', errors: [TOO_SHORT, NO_UPPERCASE, NO_LOWERCASE, NO_DIGIT, NO_SPECIAL] },
  ])('checks a password with $name', ({ password, errors }) => {
    expect(validatePasswordStrength(password)).toEqual({ valid: errors.length === 0, errors })
  })
})
