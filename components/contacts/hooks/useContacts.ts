'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import useSWR, { mutate as globalMutate } from 'swr'
import { toast } from 'sonner'
import { api, ApiError } from '@/lib/client/api'
import type { Contact, CustomFieldDefinition } from '@/lib/types/contact'
import { useConfirmDialog } from '@/components/ui/confirm-dialog'

const LIMIT = 25
const GENERIC_IDENTITY_USERNAMES = new Set(['instagram user', 'facebook user', 'telegram user'])

interface ContactsMetadata {
  leadSources: { id: string; name: string; slug: string }[]
  customFields: CustomFieldDefinition[]
  members: { user: { id: string; name: string | null; email: string } }[]
}

interface ListWithMetadataResponse {
  contacts: Contact[]
  total: number
  page: number
  limit: number
  totalPages: number
  metadata?: ContactsMetadata
}

const contactsFetcher = (url: string) =>
  fetch(url, { credentials: 'include', cache: 'no-store' }).then((res) =>
    res.ok ? res.json() as Promise<ListWithMetadataResponse> : Promise.reject(new Error('Failed to fetch'))
  )

function buildContactsKey(
  page: number,
  debouncedSearch: string,
  includeArchived: boolean,
  selectedLeadSource: string
): string {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(LIMIT),
    ...(debouncedSearch && { q: debouncedSearch.trim() }),
    ...(includeArchived && { includeArchived: 'true' }),
    ...(selectedLeadSource && selectedLeadSource !== 'all' && { leadSourceId: selectedLeadSource }),
  })
  return `/api/contacts/list-with-metadata?${params.toString()}`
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
  fetchContacts: (reset?: boolean) => void | Promise<unknown>
  updateContact: (updated: Contact) => void
}

export function useContacts(): UseContactsReturn {
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [includeArchived, setIncludeArchived] = useState(false)
  const [selectedLeadSource, setSelectedLeadSource] = useState('all')

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 500)
    return () => clearTimeout(timer)
  }, [search])

  const key = useMemo(
    () => buildContactsKey(page, debouncedSearch, includeArchived, selectedLeadSource),
    [page, debouncedSearch, includeArchived, selectedLeadSource]
  )

  const { data, isLoading, mutate } = useSWR<ListWithMetadataResponse>(key, contactsFetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 2000,
  })

  const contacts = data?.contacts ?? []
  const total = data?.total ?? 0
  const totalPages = data?.totalPages ?? Math.ceil(total / LIMIT)
  const metadata = data?.metadata

  const leadSources = useMemo(
    () => (metadata?.leadSources ?? []).map((ls) => ({ id: ls.id, name: ls.name })),
    [metadata?.leadSources]
  )
  const customFields = metadata?.customFields ?? []
  const users = metadata?.members ?? []

  const fetchContacts = useCallback(
    (reset = false) => {
      if (reset) {
        setPage(1)
        const keyFirst = buildContactsKey(1, debouncedSearch, includeArchived, selectedLeadSource)
        void globalMutate(keyFirst)
      } else {
        void mutate()
      }
    },
    [debouncedSearch, includeArchived, selectedLeadSource, mutate]
  )

  const updateContact = useCallback(
    (updated: Contact) => {
      void mutate(
        (prev) =>
          prev
            ? { ...prev, contacts: prev.contacts.map((c) => (c.id === updated.id ? updated : c)) }
            : prev,
        false
      )
    },
    [mutate]
  )

  return {
    contacts,
    total,
    page,
    totalPages,
    loading: isLoading,
    search,
    includeArchived,
    selectedLeadSource,
    leadSources,
    customFields,
    users,
    setPage,
    setSearch: (nextSearch: string) => {
      setPage(1)
      setSearch(nextSearch)
    },
    setIncludeArchived: (archived: boolean) => {
      setPage(1)
      setIncludeArchived(archived)
    },
    setSelectedLeadSource: (sourceId: string) => {
      setPage(1)
      setSelectedLeadSource(sourceId)
    },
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
  const { confirmAsync } = useConfirmDialog()
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [isBulkActionLoading, setIsBulkActionLoading] = useState(false)

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    )
  }, [])

  const toggleSelectAll = useCallback((contacts: Contact[]) => {
    const visibleIds = contacts.map((contact) => contact.id)
    const visibleIdSet = new Set(visibleIds)
    const allVisibleSelected =
      visibleIds.length > 0 && visibleIds.every((contactId) => selectedIds.includes(contactId))

    if (allVisibleSelected) {
      setSelectedIds((prev) => prev.filter((contactId) => !visibleIdSet.has(contactId)))
      return
    }

    setSelectedIds((prev) => {
      const next = new Set(prev)
      for (const contactId of visibleIds) {
        next.add(contactId)
      }
      return Array.from(next)
    })
  }, [selectedIds])

  const clearSelection = useCallback(() => setSelectedIds([]), [])

  const handleArchive = useCallback(async (contact: Contact, onSuccess: () => void) => {
    const isArchived = !!contact.archivedAt
    try {
      await api.request(`/api/contacts/${contact.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ archived: !isArchived }),
      })
      toast.success(isArchived ? 'Mijoz tiklandi' : 'Mijoz arxivlandi')
      onSuccess()
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Mijozni yangilashda xatolik')
    }
  }, [])

  const handleDelete = useCallback(async (contact: Contact, onSuccess: () => void) => {
    const name = contact.name || contact.email || contact.phone || 'Mijoz'
    const confirmed = await confirmAsync({
      title: "Mijozni o'chirish",
      message: `${name}ni butunlay o'chirishni xohlaysizmi? Bu amalni bekor qilib bo'lmaydi.`,
      confirmLabel: "O'chirish",
      cancelLabel: "Bekor qilish",
      variant: "destructive",
    })
    if (!confirmed) {
      return
    }
    try {
      await api.request(`/api/contacts/${contact.id}`, { method: 'DELETE' })
      toast.success('Mijoz ro\'yxatdan va bazadan o\'chirildi')
      onSuccess()
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Mijozni o\'chirishda xatolik')
    }
  }, [confirmAsync])

  const handleBulkDelete = useCallback(async (onSuccess: () => void) => {
    const confirmed = await confirmAsync({
      title: "Mijozlarni ommaviy o'chirish",
      message: `${selectedIds.length} ta mijozni ro'yxatdan va bazadan butunlay o'chirishni xohlaysizmi? Bu amalni bekor qilib bo'lmaydi.`,
      confirmLabel: "O'chirish",
      cancelLabel: "Bekor qilish",
      variant: "destructive",
    })
    if (!confirmed) return
    setIsBulkActionLoading(true)
    try {
      await api.request('/api/contacts/bulk', {
        method: 'DELETE',
        body: JSON.stringify({ ids: selectedIds }),
      })
      toast.success(`${selectedIds.length} ta mijoz o'chirildi`)
      setSelectedIds([])
      onSuccess()
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Ommaviy o\'chirishda xatolik')
    } finally {
      setIsBulkActionLoading(false)
    }
  }, [confirmAsync, selectedIds])

  const handleBulkChangeOwner = useCallback(async (ownerId: string, onSuccess: () => void) => {
    setIsBulkActionLoading(true)
    try {
      await api.request('/api/contacts/bulk', {
        method: 'PATCH',
        body: JSON.stringify({ ids: selectedIds, ownerId }),
      })
      toast.success('Tanlangan mijozlar mas\'uli o\'zgartirildi')
      setSelectedIds([])
      onSuccess()
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Ommaviy tahrirlashda xatolik')
    } finally {
      setIsBulkActionLoading(false)
    }
  }, [selectedIds])

  const handleExport = useCallback(async () => {
    try {
      const res = await fetch('/api/contacts/export', { credentials: 'include' })
      if (res.ok) {
        const blob = await res.blob()
        const url = window.URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `mijozlar-eksport-${new Date().toISOString().split('T')[0]}.csv`
        document.body.appendChild(a)
        a.click()
        a.remove()
        window.URL.revokeObjectURL(url)
        toast.success('Eksport muvaffaqiyatli yakunlandi')
      } else {
        toast.error('Eksportda xatolik')
      }
    } catch {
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
  const identities = contact.identities ?? []
  if (identities.length > 0) {
    const ident = identities[0]
    const value = getContactIdentityDisplayValue(ident)
    if (value.startsWith('#')) return `${getIdentityProviderLabel(ident.provider)} ${value}`
    return value || ident.externalId
  }
  return 'Noma\'lum'
}

function isGenericIdentityUsername(username: string | null): boolean {
  const normalized = username?.trim().replace(/\s+/g, ' ').toLowerCase()
  return normalized ? GENERIC_IDENTITY_USERNAMES.has(normalized) : false
}

function getIdentityProviderLabel(provider: string): string {
  const normalized = provider.trim().toLowerCase()
  if (normalized === 'instagram') return 'Instagram'
  if (normalized === 'facebook') return 'Facebook'
  if (normalized === 'telegram') return 'Telegram'
  return provider
}

export function getContactIdentityDisplayValue(identity: Contact['identities'][number]): string {
  const username = identity.username?.trim()
  if (username && !isGenericIdentityUsername(username)) return username

  const externalId = identity.externalId.trim()
  if (!externalId) return ''

  const normalizedProvider = identity.provider.trim().toLowerCase()
  if (normalizedProvider === 'instagram' || normalizedProvider === 'facebook') {
    return `#${externalId.slice(-6)}`
  }

  return externalId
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
