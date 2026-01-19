import bcrypt from "bcryptjs"
import crypto from "crypto"

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10)
}

export async function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  return bcrypt.compare(password, passwordHash)
}

export function hashToken(token: string): string {
  const secret = process.env.SESSION_SECRET
  if (!secret) {
    throw new Error('SESSION_SECRET environment variable must be set')
  }
  return crypto.createHash("sha256").update(token + secret).digest("hex")
}

export function generateToken(byteLength = 32): string {
  return crypto.randomBytes(byteLength).toString("hex")
}

export function createResetToken(ttlMinutes = 60) {
  const token = generateToken()
  const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000)
  return { token, tokenHash: hashToken(token), expiresAt }
}

export function sessionExpiry(days = 1): Date {
  const expiresAt = new Date()
  expiresAt.setDate(expiresAt.getDate() + days)
  return expiresAt
}

export const PASSWORD_MIN_LENGTH = 8
export const PASSWORD_MAX_LENGTH = 128

export function validatePasswordStrength(password: string): {
  valid: boolean
  errors: string[]
} {
  const errors: string[] = []

  if (password.length < PASSWORD_MIN_LENGTH) {
    errors.push(`Parol kamida ${PASSWORD_MIN_LENGTH} ta belgidan iborat bo'lishi kerak`)
  }

  if (password.length > PASSWORD_MAX_LENGTH) {
    errors.push(`Parol ${PASSWORD_MAX_LENGTH} ta belgidan oshmasligi kerak`)
  }

  return {
    valid: errors.length === 0,
    errors,
  }
}
