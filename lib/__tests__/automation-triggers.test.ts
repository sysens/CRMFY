import { describe, it, expect, vi } from 'vitest'
import { z } from 'zod'

const stageEntryTriggerSchema = z.object({
  stageId: z.string().min(1),
})

const createTaskActionSchema = z.object({
  type: z.enum(['call', 'meet', 'message', 'email']).default('call'),
  dueInMinutes: z.number().int().nonnegative().optional(),
  ownerId: z.string().min(1).optional(),
})

const addTagActionSchema = z.object({
  tag: z.string().min(1),
})

const changeStageActionSchema = z.object({
  stageId: z.string().min(1),
})

const sendWebhookActionSchema = z.object({
  url: z.string().url(),
  secret: z.string().optional(),
})

function extractStageIdFromPayload(payload?: Record<string, unknown>): string | null {
  if (!payload) return null
  
  const maybeToStage = 'toStageId' in payload ? payload.toStageId : null
  if (typeof maybeToStage === 'string' && maybeToStage.length > 0) {
    return maybeToStage
  }
  
  const maybeStage = 'stageId' in payload ? payload.stageId : null
  if (typeof maybeStage === 'string' && maybeStage.length > 0) {
    return maybeStage
  }
  
  return null
}

function shouldTriggerAutomation(eventName: string): boolean {
  return eventName === 'deal.stage_changed' || eventName === 'deal.created'
}

function calculateTaskDueDate(dueInMinutes: number = 0): Date {
  return new Date(Date.now() + dueInMinutes * 60_000)
}

function addTagToArray(existingTags: string[], newTag: string): string[] {
  if (existingTags.includes(newTag)) {
    return existingTags
  }
  return [...existingTags, newTag]
}

describe('Automation Trigger Conditions', () => {
  it('should trigger on deal.stage_changed event', () => {
    expect(shouldTriggerAutomation('deal.stage_changed')).toBe(true)
  })
  
  it('should trigger on deal.created event', () => {
    expect(shouldTriggerAutomation('deal.created')).toBe(true)
  })
  
  it('should not trigger on other events', () => {
    expect(shouldTriggerAutomation('contact.created')).toBe(false)
    expect(shouldTriggerAutomation('task.completed')).toBe(false)
    expect(shouldTriggerAutomation('message.received')).toBe(false)
  })
})

describe('Stage Entry Trigger Schema', () => {
  it('should validate correct stage entry config', () => {
    const config = { stageId: 'stage_123' }
    const result = stageEntryTriggerSchema.safeParse(config)
    
    expect(result.success).toBe(true)
  })
  
  it('should reject empty stageId', () => {
    const config = { stageId: '' }
    const result = stageEntryTriggerSchema.safeParse(config)
    
    expect(result.success).toBe(false)
  })
  
  it('should reject missing stageId', () => {
    const config = {}
    const result = stageEntryTriggerSchema.safeParse(config)
    
    expect(result.success).toBe(false)
  })
})

describe('Stage ID Extraction', () => {
  it('should extract toStageId from payload', () => {
    const payload = { toStageId: 'stage_456', fromStageId: 'stage_123' }
    expect(extractStageIdFromPayload(payload)).toBe('stage_456')
  })
  
  it('should fallback to stageId when toStageId not present', () => {
    const payload = { stageId: 'stage_789' }
    expect(extractStageIdFromPayload(payload)).toBe('stage_789')
  })
  
  it('should return null for undefined payload', () => {
    expect(extractStageIdFromPayload(undefined)).toBeNull()
  })
  
  it('should return null when no stage IDs present', () => {
    const payload = { dealId: 'deal_123' }
    expect(extractStageIdFromPayload(payload)).toBeNull()
  })
})

describe('Create Task Action', () => {
  it('should validate correct task config', () => {
    const config = {
      type: 'call',
      dueInMinutes: 60,
      ownerId: 'user_123',
    }
    
    const result = createTaskActionSchema.safeParse(config)
    expect(result.success).toBe(true)
  })
  
  it('should use default type when not provided', () => {
    const config = { ownerId: 'user_123' }
    const result = createTaskActionSchema.safeParse(config)
    
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data.type).toBe('call')
    }
  })
  
  it('should reject invalid task type', () => {
    const config = { type: 'invalid_type' }
    const result = createTaskActionSchema.safeParse(config)
    
    expect(result.success).toBe(false)
  })
  
  it('should calculate correct due date', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2025-12-12T10:00:00Z'))
    
    const dueDate = calculateTaskDueDate(60)
    expect(dueDate.toISOString()).toBe('2025-12-12T11:00:00.000Z')
    
    vi.useRealTimers()
  })
  
  it('should handle zero minutes for immediate task', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2025-12-12T10:00:00Z'))
    
    const dueDate = calculateTaskDueDate(0)
    expect(dueDate.toISOString()).toBe('2025-12-12T10:00:00.000Z')
    
    vi.useRealTimers()
  })
})

describe('Add Tag Action', () => {
  it('should validate correct tag config', () => {
    const config = { tag: 'hot-lead' }
    const result = addTagActionSchema.safeParse(config)
    
    expect(result.success).toBe(true)
  })
  
  it('should reject empty tag', () => {
    const config = { tag: '' }
    const result = addTagActionSchema.safeParse(config)
    
    expect(result.success).toBe(false)
  })
  
  it('should add tag to existing array', () => {
    const existing = ['tag1', 'tag2']
    const result = addTagToArray(existing, 'tag3')
    
    expect(result).toEqual(['tag1', 'tag2', 'tag3'])
  })
  
  it('should not duplicate existing tag', () => {
    const existing = ['tag1', 'tag2']
    const result = addTagToArray(existing, 'tag2')
    
    expect(result).toEqual(['tag1', 'tag2'])
  })
  
  it('should handle empty array', () => {
    const existing: string[] = []
    const result = addTagToArray(existing, 'tag1')
    
    expect(result).toEqual(['tag1'])
  })
})

describe('Change Stage Action', () => {
  it('should validate correct stage config', () => {
    const config = { stageId: 'stage_new' }
    const result = changeStageActionSchema.safeParse(config)
    
    expect(result.success).toBe(true)
  })
  
  it('should reject empty stageId', () => {
    const config = { stageId: '' }
    const result = changeStageActionSchema.safeParse(config)
    
    expect(result.success).toBe(false)
  })
})

describe('Send Webhook Action', () => {
  it('should validate correct webhook config', () => {
    const config = {
      url: 'https://example.com/webhook',
      secret: 'my-secret',
    }
    
    const result = sendWebhookActionSchema.safeParse(config)
    expect(result.success).toBe(true)
  })
  
  it('should allow webhook without secret', () => {
    const config = { url: 'https://example.com/webhook' }
    const result = sendWebhookActionSchema.safeParse(config)
    
    expect(result.success).toBe(true)
  })
  
  it('should reject invalid URL', () => {
    const config = { url: 'not-a-valid-url' }
    const result = sendWebhookActionSchema.safeParse(config)
    
    expect(result.success).toBe(false)
  })
  
  it('should reject missing URL', () => {
    const config = { secret: 'my-secret' }
    const result = sendWebhookActionSchema.safeParse(config)
    
    expect(result.success).toBe(false)
  })
})
