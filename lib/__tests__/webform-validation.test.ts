import { describe, it, expect } from 'vitest'

type WebformField = {
  key: string
  label: string
  type: string
  required?: boolean
}

function validateWebformPayload(
  fields: WebformField[],
  payload: Record<string, unknown>
): string[] {
  const errors: string[] = []
  
  for (const field of fields) {
    if (field.required && !payload[field.key]) {
      errors.push(`${field.label} is required`)
    }
  }
  
  return errors
}

function extractContactInfo(payload: Record<string, unknown>): {
  name: string
  email: string | null
  phone: string | null
} {
  const name = (payload.name || payload.full_name || payload.firstName || 'Unknown') as string
  const email = (payload.email || null) as string | null
  const phone = (payload.phone || payload.tel || null) as string | null
  
  return { name, email, phone }
}

describe('Webform Validation', () => {
  it('should return errors for missing required fields', () => {
    const fields: WebformField[] = [
      { key: 'name', label: 'Full Name', type: 'text', required: true },
      { key: 'email', label: 'Email', type: 'email', required: true },
      { key: 'phone', label: 'Phone', type: 'tel', required: false },
    ]
    
    const payload = { phone: '+998901234567' }
    const errors = validateWebformPayload(fields, payload)
    
    expect(errors).toHaveLength(2)
    expect(errors).toContain('Full Name is required')
    expect(errors).toContain('Email is required')
  })
  
  it('should return no errors when all required fields present', () => {
    const fields: WebformField[] = [
      { key: 'name', label: 'Full Name', type: 'text', required: true },
      { key: 'email', label: 'Email', type: 'email', required: true },
    ]
    
    const payload = { name: 'John Doe', email: 'john@example.com' }
    const errors = validateWebformPayload(fields, payload)
    
    expect(errors).toHaveLength(0)
  })
  
  it('should allow optional fields to be empty', () => {
    const fields: WebformField[] = [
      { key: 'name', label: 'Name', type: 'text', required: true },
      { key: 'company', label: 'Company', type: 'text', required: false },
    ]
    
    const payload = { name: 'Jane Doe' }
    const errors = validateWebformPayload(fields, payload)
    
    expect(errors).toHaveLength(0)
  })
})

describe('Contact Info Extraction', () => {
  it('should extract name from various field names', () => {
    expect(extractContactInfo({ name: 'John' }).name).toBe('John')
    expect(extractContactInfo({ full_name: 'Jane Doe' }).name).toBe('Jane Doe')
    expect(extractContactInfo({ firstName: 'Bob' }).name).toBe('Bob')
  })
  
  it('should default to "Unknown" when no name fields present', () => {
    expect(extractContactInfo({}).name).toBe('Unknown')
  })
  
  it('should extract email when present', () => {
    const result = extractContactInfo({ email: 'test@example.com' })
    expect(result.email).toBe('test@example.com')
  })
  
  it('should return null for missing email', () => {
    const result = extractContactInfo({ name: 'Test' })
    expect(result.email).toBeNull()
  })
  
  it('should extract phone from various field names', () => {
    expect(extractContactInfo({ phone: '+998901234567' }).phone).toBe('+998901234567')
    expect(extractContactInfo({ tel: '+998901234567' }).phone).toBe('+998901234567')
  })
})

describe('Webform Lead Source Format', () => {
  it('should format lead source correctly', () => {
    const webformId = 'wf_abc123'
    const leadSource = `webform:${webformId}`
    
    expect(leadSource).toBe('webform:wf_abc123')
    expect(leadSource.startsWith('webform:')).toBe(true)
  })
})
