'use client'

import { useState, useEffect, useCallback } from 'react'
import { toast } from 'sonner'
import type { Contact, ContactsResponse, CustomFieldDefinition } from '@/lib/types/contact'

const LIMIT = 25

interface ContactsMetadata {
  leadSources: { id: string; name: string; slug: string }[]
  customFields: CustomFieldDefinition[]
  members: { user: { id: string; name: string | null; email: string } }[]
}

interface UseContactsReturn {
  contacts: Contact[]
  total: number
  page: number
  totalPages: number
  loading: boolean
  search: string
  includeArchived: boolean
  selectedLeadSource: string
  leadSources: { id: string; name: string }[]
  customFields: CustomFieldDefinition[]
  users: { user: { id: string; name: string | null; email: string } }[]
  setPage: (page: number) => void
  setSearch: (search: string) => void
  setIncludeArchived: (archived: boolean) => void
  setSelectedLeadSource: (sourceId: string) => void
  fetchContacts: (reset?: boolean) => Promise<void>
  updateContact: (updated: Contact) => void
}

export function useContacts(): UseContactsReturn {
  const [contacts, setContacts] = useState<Contact[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [includeArchived, setIncludeArchived] = useState(false)
  const [selectedLeadSource, setSelectedLeadSource] = useState('all')
  const [leadSources, setLeadSources] = useState<{ id: string; name: string }[]>([])
  const [customFields, setCustomFields] = useState<CustomFieldDefinition[]>([])
  const [users, setUsers] = useState<{ user: { id: string; name: string | null; email: string } }[]>([])
  const [metadataLoaded, setMetadataLoaded] = useState(false)

  const totalPages = Math.ceil(total / LIMIT)

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search)
    }, 500)
    return () => clearTimeout(timer)
  }, [search])

  const fetchContacts = useCallback(async (reset = false) => {
    setLoading(true)
    try {
      const currentPage = reset ? 1 : page
      const currentOffset = (currentPage - 1) * LIMIT
      
      const params = new URLSearchParams({
        limit: String(LIMIT),
        offset: String(currentOffset),
        ...(debouncedSearch && { q: debouncedSearch }),
        ...(includeArchived && { includeArchived: 'true' }),
        ...(selectedLeadSource && selectedLeadSource !== 'all' && { leadSourceId: selectedLeadSource }),
      })
      
      const endpoint = metadataLoaded 
        ? `/api/contacts?${params}` 
        : `/api/contacts/list-with-metadata?${params}`
      
      const res = await fetch(endpoint)
      if (!res.ok) throw new Error('Failed to fetch')
      
      const data = await res.json()
      setContacts(data.contacts)
      setTotal(data.total)
      
      if (data.metadata && !metadataLoaded) {
        setLeadSources(data.metadata.leadSources || [])
        setCustomFields(data.metadata.customFields || [])
        setUsers(data.metadata.members || [])
        setMetadataLoaded(true)
      }
      
      if (reset) {
        setPage(1)
      }
    } catch (err) {
      console.error('Failed to load contacts:', err)
    } finally {
      setLoading(false)
    }
  }, [page, debouncedSearch, includeArchived, selectedLeadSource, metadataLoaded])

  useEffect(() => {
    fetchContacts(true)
  }, [debouncedSearch, includeArchived, selectedLeadSource])

  useEffect(() => {
    if (page > 1) {
      fetchContacts(false)
    }
  }, [page])

  const updateContact = useCallback((updated: Contact) => {
    setContacts(prev => prev.map(c => c.id === updated.id ? updated : c))
  }, [])

  return {
    contacts,
    total,
    page,
    totalPages,
    loading,
    search,
    includeArchived,
    selectedLeadSource,
    leadSources,
    customFields,
    users,
    setPage,
    setSearch,
    setIncludeArchived,
    setSelectedLeadSource,
    fetchContacts,
    updateContact,
  }
}

interface UseContactActionsReturn {
  selectedIds: string[]
  isBulkActionLoading: boolean
  toggleSelect: (id: string) => void
  toggleSelectAll: (contacts: Contact[]) => void
  clearSelection: () => void
  handleArchive: (contact: Contact, onSuccess: () => void) => Promise<void>
  handleDelete: (contact: Contact, onSuccess: () => void) => Promise<void>
  handleBulkDelete: (onSuccess: () => void) => Promise<void>
  handleBulkChangeOwner: (ownerId: string, onSuccess: () => void) => Promise<void>
  handleExport: () => Promise<void>
}

export function useContactActions(): UseContactActionsReturn {
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [isBulkActionLoading, setIsBulkActionLoading] = useState(false)

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds(prev => 
      prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
    )
  }, [])

  const toggleSelectAll = useCallback((contacts: Contact[]) => {
    if (selectedIds.length === contacts.length) {
      setSelectedIds([])
    } else {
      setSelectedIds(contacts.map(c => c.id))
    }
  }, [selectedIds.length])

  const clearSelection = useCallback(() => {
    setSelectedIds([])
  }, [])

  const handleArchive = useCallback(async (contact: Contact, onSuccess: () => void) => {
    const isArchived = !!contact.archivedAt
    try {
      const res = await fetch(`/api/contacts/${contact.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ archived: !isArchived }),
      })
      if (res.ok) {
        toast.success(isArchived ? 'Kontakt tiklandi' : 'Kontakt arxivlandi')
        onSuccess()
      }
    } catch (err) {
      toast.error('Kontaktni yangilashda xatolik')
    }
  }, [])

  const handleDelete = useCallback(async (contact: Contact, onSuccess: () => void) => {
    const name = contact.name || contact.email || contact.phone || 'Kontakt'
    if (!window.confirm(`${name}ni o'chirishni xohlaysizmi?`)) {
      return
    }

    try {
      const res = await fetch(`/api/contacts/${contact.id}`, {
        method: 'DELETE',
      })
      if (res.ok) {
        toast.success('Kontakt o\'chirildi')
        onSuccess()
      } else {
        const data = await res.json()
        toast.error(data.error || 'Kontaktni o\'chirishda xatolik')
      }
    } catch (err) {
      toast.error('Kontaktni o\'chirishda xatolik')
    }
  }, [])

  const handleBulkDelete = useCallback(async (onSuccess: () => void) => {
    if (!window.confirm(`${selectedIds.length} ta kontaktni o'chirishni xohlaysizmi?`)) return
    setIsBulkActionLoading(true)
    try {
      const res = await fetch('/api/contacts/bulk', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: selectedIds }),
      })
      if (res.ok) {
        toast.success(`${selectedIds.length} ta kontakt o'chirildi`)
        setSelectedIds([])
        onSuccess()
      } else {
        toast.error('Ommaviy o\'chirishda xatolik')
      }
    } catch (err) {
      toast.error('Ommaviy o\'chirishda xatolik')
    } finally {
      setIsBulkActionLoading(false)
    }
  }, [selectedIds])

  const handleBulkChangeOwner = useCallback(async (ownerId: string, onSuccess: () => void) => {
    setIsBulkActionLoading(true)
    try {
      const res = await fetch('/api/contacts/bulk', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: selectedIds, ownerId }),
      })
      if (res.ok) {
        toast.success('Tanlangan kontaktlar mas\'uli o\'zgartirildi')
        setSelectedIds([])
        onSuccess()
      } else {
        toast.error('Ommaviy tahrirlashda xatolik')
      }
    } catch (err) {
      toast.error('Ommaviy tahrirlashda xatolik')
    } finally {
      setIsBulkActionLoading(false)
    }
  }, [selectedIds])

  const handleExport = useCallback(async () => {
    try {
      const res = await fetch('/api/contacts/export')
      if (res.ok) {
        const blob = await res.blob()
        const url = window.URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `kontaktlar-eksport-${new Date().toISOString().split('T')[0]}.csv`
        document.body.appendChild(a)
        a.click()
        a.remove()
        toast.success('Eksport muvaffaqiyatli yakunlandi')
      } else {
        toast.error('Eksportda xatolik')
      }
    } catch (err) {
      toast.error('Eksportda xatolik')
    }
  }, [])

  return {
    selectedIds,
    isBulkActionLoading,
    toggleSelect,
    toggleSelectAll,
    clearSelection,
    handleArchive,
    handleDelete,
    handleBulkDelete,
    handleBulkChangeOwner,
    handleExport,
  }
}

export function getContactDisplayName(contact: Contact): string {
  if (contact.name) return contact.name
  if (contact.email) return contact.email
  if (contact.phone) return contact.phone
  if (contact.identities.length > 0) {
    const ident = contact.identities[0]
    return ident.username || ident.externalId
  }
  return 'Noma\'lum'
}

export function getContactInitials(contact: Contact): string {
  const name = getContactDisplayName(contact)
  return name.slice(0, 2).toUpperCase()
}

export function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}
