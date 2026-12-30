import { describe, it, expect } from 'vitest'
import { z } from 'zod'

const updateSchema = z.object({
  update_id: z.number(),
  message: z
    .object({
      message_id: z.number(),
      date: z.number(),
      text: z.string().optional(),
      chat: z.object({
        id: z.number(),
        username: z.string().optional(),
        first_name: z.string().optional(),
        last_name: z.string().optional(),
      }),
      from: z
        .object({
          id: z.number(),
          username: z.string().optional(),
          first_name: z.string().optional(),
          last_name: z.string().optional(),
        })
        .optional(),
    })
    .optional(),
})

function validateWebhookSecret(incomingSecret: string, envSecret: string | undefined): boolean {
  if (!envSecret) return false
  return incomingSecret === envSecret
}

describe('Telegram Webhook Validation', () => {
  it('should validate correct webhook payload', () => {
    const payload = {
      update_id: 123456789,
      message: {
        message_id: 1,
        date: 1702400000,
        text: 'Hello from Telegram',
        chat: {
          id: 12345678,
          username: 'testuser',
          first_name: 'Test',
          last_name: 'User',
        },
      },
    }
    
    const result = updateSchema.safeParse(payload)
    expect(result.success).toBe(true)
  })
  
  it('should reject payload without update_id', () => {
    const payload = {
      message: {
        message_id: 1,
        date: 1702400000,
        chat: { id: 12345678 },
      },
    }
    
    const result = updateSchema.safeParse(payload)
    expect(result.success).toBe(false)
  })
  
  it('should allow payload without message (callback queries, etc.)', () => {
    const payload = {
      update_id: 123456789,
    }
    
    const result = updateSchema.safeParse(payload)
    expect(result.success).toBe(true)
  })
  
  it('should allow message without text (photos, stickers, etc.)', () => {
    const payload = {
      update_id: 123456789,
      message: {
        message_id: 1,
        date: 1702400000,
        chat: { id: 12345678 },
      },
    }
    
    const result = updateSchema.safeParse(payload)
    expect(result.success).toBe(true)
  })
})

describe('Webhook Secret Validation', () => {
  it('should return true when secrets match', () => {
    expect(validateWebhookSecret('abc123', 'abc123')).toBe(true)
  })
  
  it('should return false when secrets do not match', () => {
    expect(validateWebhookSecret('abc123', 'xyz789')).toBe(false)
  })
  
  it('should return false when env secret is undefined', () => {
    expect(validateWebhookSecret('abc123', undefined)).toBe(false)
  })
  
  it('should return false when env secret is empty', () => {
    expect(validateWebhookSecret('abc123', '')).toBe(false)
  })
})

describe('Telegram Idempotency', () => {
  it('should generate unique idempotency key from update_id', () => {
    const updateId = 123456789
    const key = String(updateId)
    
    expect(key).toBe('123456789')
  })
  
  it('should convert message timestamp to Date correctly', () => {
    const unixTimestamp = 1702400000
    const date = new Date(unixTimestamp * 1000)
    
    expect(date.getFullYear()).toBe(2023)
    expect(date.getMonth()).toBe(11)
    expect(date.getDate()).toBe(12)
  })
})
