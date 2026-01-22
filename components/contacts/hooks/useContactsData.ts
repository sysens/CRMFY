'use client'

import { useState, useEffect, useCallback } from 'react'

export type CustomFieldType =
  | 'text'
  | 'number'
  | 'date'
  | 'boolean'
  | 'single_select'
  | 'multi_select'
  | 'phone'
  | 'email'

export interface CustomFieldDefinition {
  id: string
  key: string
  label: string
  type: CustomFieldType
  optionsJson?: string[] | null
  required: boolean
}

export type CustomFieldValueType = string | number | boolean | string[] | null

export interface CustomFieldValue {
  id: string
  fieldId: string
  value: CustomFieldValueType
  field: CustomFieldDefinition
}

export interface ContactIdentity {
  id: string
  provider: string
  externalId: string
  username?: string | null
  phone?: string | null
}

export interface Contact {
  id: string
  name?: string | null
  phone?: string | null
  email?: string | null
  owner?: { id: string; name?: string | null } | null
  leadSource?: { id: string; name: string } | null
  identities?: ContactIdentity[]
  customFields?: CustomFieldValue[]
  archivedAt?: string | null
  createdAt: string
}

export interface ContactFormState {
  name: string
  phone: string
  email: string
  owner: { id: string; name: string | null } | null
  leadSourceId: string
  customFieldValues: Record<string, CustomFieldValueType>
}

export interface LeadSource {
  id: string
  name: string
}

interface UseContactsDataReturn {
  contacts: Contact[]
  total: number
  nextOffset: number | null
  loading: boolean
  error: string | null
  message: string | null
  definitions: CustomFieldDefinition[]
  leadSources: LeadSource[]
  loadContacts: (reset?: boolean, offset?: number, search?: string, archived?: boolean, source?: string) => Promise<void>
  setError: (error: string | null) => void
  setMessage: (message: string | null) => void
}

export function useContactsData(): UseContactsDataReturn {
  const [contacts, setContacts] = useState<Contact[]>([])
  const [total, setTotal] = useState(0)
  const [nextOffset, setNextOffset] = useState<number | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [definitions, setDefinitions] = useState<CustomFieldDefinition[]>([])
  const [leadSources, setLeadSources] = useState<LeadSource[]>([])

  useEffect(() => {
    const loadDefinitions = async () => {
      try {
        const res = await fetch('/api/custom-fields/definitions?entityType=contact', { cache: 'no-store' })
        if (!res.ok) throw new Error('Failed to load custom fields')
        const data = await res.json()
        setDefinitions(data.definitions || [])
      } catch (err) {
        console.error(err)
      }
    }

    const loadLeadSources = async () => {
      try {
        const res = await fetch('/api/lead-sources?active=true')
        if (res.ok) {
          const data = await res.json()
          setLeadSources(data.sources || [])
        }
      } catch (err) {
        console.error(err)
      }
    }

    loadDefinitions()
    loadLeadSources()
  }, [])

  const loadContacts = useCallback(async (
    reset = false,
    offset = 0,
    searchValue = '',
    archived = false,
    source = 'all'
  ) => {
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams({ limit: '20', offset: String(offset) })
      if (searchValue.trim()) params.set('q', searchValue.trim())
      if (archived) params.set('includeArchived', 'true')
      if (source !== 'all') params.set('leadSourceId', source)

      const res = await fetch(`/api/contacts?${params.toString()}`, { cache: 'no-store' })
      if (!res.ok) throw new Error('Failed to load contacts')
      const data = await res.json()
      setContacts((prev) => (reset ? data.contacts || [] : [...prev, ...(data.contacts || [])]))
      setTotal(data.total ?? (data.contacts?.length || 0))
      setNextOffset(data.nextOffset ?? null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kontaktlarni yuklashda xatolik')
    } finally {
      setLoading(false)
    }
  }, [])

  return {
    contacts,
    total,
    nextOffset,
    loading,
    error,
    message,
    definitions,
    leadSources,
    loadContacts,
    setError,
    setMessage,
  }
}

// Utility functions
export const getInitials = (name?: string | null) => {
  if (!name) return '??'
  const trimmed = name.trim()
  if (!trimmed) return '??'
  return trimmed
    .split(' ')
    .filter(Boolean)
    .map((n) => n[0])
    .join('')
    .toUpperCase()
    .slice(0, 2)
}

export const formatPhoneDisplay = (phone?: string | null) => {
  if (!phone) return '—'
  const digits = phone.replace(/\D/g, '')
  if (!digits) return phone
  const parts = [digits.slice(0, 3), digits.slice(3, 6), digits.slice(6, 10), digits.slice(10)].filter(Boolean)
  return `+${parts.join(' ')}`
}

export const formatCustomFieldValue = (cf: CustomFieldValue) => {
  const value = cf.value
  switch (cf.field.type) {
    case 'date':
      return value ? new Date(String(value)).toLocaleDateString() : '—'
    case 'boolean':
      return value ? 'Ha' : 'Yo\'q'
    case 'multi_select':
      return Array.isArray(value) ? value.join(', ') : value || '—'
    case 'number':
      return value === null || value === undefined ? '—' : String(value)
    default:
      return value ? String(value) : '—'
  }
}

export const buildCustomFieldState = (
  defs: CustomFieldDefinition[],
  contact?: Contact
): Record<string, CustomFieldValueType> => {
  const initial: Record<string, CustomFieldValueType> = {}
  for (const def of defs) {
    const existing = contact?.customFields?.find((cf) => cf.fieldId === def.id)
    if (existing) {
      initial[def.id] = existing.value ?? (def.type === 'multi_select' ? [] : '')
    } else {
      initial[def.id] = def.type === 'multi_select' ? [] : ''
    }
  }
  return initial
}
