'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import useSWR, { mutate as globalMutate } from 'swr'
import { toast } from 'sonner'
import { api, ApiError } from '@/lib/client/api'
import { formatUzDate } from '@/lib/shared/uz-date'
import type { Contact, CustomFieldDefinition } from '@/lib/types/contact'
import { useConfirmDialog } from '@/components/ui/confirm-dialog'

const LIMIT = 25
/** /api/contacts/bulk bitta so'rovda qabul qiladigan eng ko'p id */
const BULK_CHUNK_SIZE = 100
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

const CONTACTS_LOAD_ERROR_MESSAGE = 'Kontaktlarni yuklashda xatolik yuz berdi'
const CONTACTS_FORBIDDEN_MESSAGE = "Kontaktlarni ko'rish uchun ruxsat yo'q"
const CONTACTS_LOAD_ERROR_TOAST_ID = 'contacts-load-error'
const CONTACTS_MAX_ERROR_RETRIES = 3
const CONTACTS_ERROR_RETRY_INTERVAL_MS = 5000

class ContactsFetchError extends Error {
  constructor(message: string, public status: number) {
    super(message)
    this.name = 'ContactsFetchError'
  }
}

async function contactsFetcher(url: string): Promise<ListWithMetadataResponse> {
  const res = await fetch(url, { credentials: 'include', cache: 'no-store' })
  if (res.ok) {
    return res.json() as Promise<ListWithMetadataResponse>
  }

  if (res.status === 403) {
    throw new ContactsFetchError(CONTACTS_FORBIDDEN_MESSAGE, res.status)
  }

  const body = (await res.json().catch(() => null)) as { error?: unknown } | null
  const rawError = body?.error
  const serverMessage = typeof rawError === 'string' ? rawError.trim() : ''
  throw new ContactsFetchError(serverMessage || CONTACTS_LOAD_ERROR_MESSAGE, res.status)
}

function getContactsErrorMessage(error: unknown): string {
  // Tarmoq xatolari (TypeError: Failed to fetch) inglizcha bo'lgani uchun umumiy xabar ko'rsatiladi
  return error instanceof ContactsFetchError ? error.message : CONTACTS_LOAD_ERROR_MESSAGE
}

export interface ContactsExportFilters {
  q: string
  leadSourceId: string
  includeArchived: boolean
}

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
  error: string | null
  search: string
  includeArchived: boolean
  selectedLeadSource: string
  leadSources: { id: string; name: string }[]
  customFields: CustomFieldDefinition[]
  users: { user: { id: string; name: string | null; email: string } }[]
  /** Ro'yxatda hozir qo'llanilayotgan filtrlar (eksport shu filtrlar bilan bajariladi) */
  activeFilters: ContactsExportFilters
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

  const { data, error: swrError, isLoading, mutate } = useSWR<ListWithMetadataResponse>(key, contactsFetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 2000,
    onSuccess: () => {
      toast.dismiss(CONTACTS_LOAD_ERROR_TOAST_ID)
    },
    onError: (err) => {
      // Bir xil id — qayta urinishlarda toast takrorlanmaydi, mavjudi yangilanadi
      toast.error(getContactsErrorMessage(err), { id: CONTACTS_LOAD_ERROR_TOAST_ID })
    },
    onErrorRetry: (err, _key, _config, revalidate, revalidateOpts) => {
      // 4xx (ruxsat yo'q, noto'g'ri so'rov) xatolarini avtomatik qayta urinish foydasiz
      if (
        err instanceof ContactsFetchError &&
        err.status >= 400 &&
        err.status < 500 &&
        err.status !== 408 &&
        err.status !== 429
      ) {
        return
      }
      if (revalidateOpts.retryCount > CONTACTS_MAX_ERROR_RETRIES) return
      setTimeout(() => {
        void revalidate(revalidateOpts)
      }, CONTACTS_ERROR_RETRY_INTERVAL_MS * revalidateOpts.retryCount)
    },
  })

  const error = swrError ? getContactsErrorMessage(swrError) : null
  const activeFilters = useMemo<ContactsExportFilters>(
    () => ({
      q: debouncedSearch.trim(),
      leadSourceId: selectedLeadSource !== 'all' ? selectedLeadSource : '',
      includeArchived,
    }),
    [debouncedSearch, selectedLeadSource, includeArchived]
  )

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
    error,
    search,
    includeArchived,
    selectedLeadSource,
    leadSources,
    customFields,
    users,
    activeFilters,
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
  handleExport: (filters?: ContactsExportFilters) => Promise<void>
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

  const runBulkAction = useCallback(async (
    init: { method: 'PATCH' | 'DELETE'; ownerId?: string },
    describe: (count: number) => string,
    fallbackError: string,
    onSuccess: () => void
  ) => {
    setIsBulkActionLoading(true)
    const processed = new Set<string>()
    let count = 0
    try {
      for (let start = 0; start < selectedIds.length; start += BULK_CHUNK_SIZE) {
        const ids = selectedIds.slice(start, start + BULK_CHUNK_SIZE)
        const result = await api.request<{ count: number }>('/api/contacts/bulk', {
          method: init.method,
          body: JSON.stringify({ ids, ownerId: init.ownerId }),
        })
        count += result.count
        ids.forEach((id) => processed.add(id))
      }
      toast.success(describe(count))
    } catch (err) {
      const message = err instanceof ApiError ? err.message : fallbackError
      toast.error(processed.size > 0 ? `${describe(count)}. Qolganlari bajarilmadi: ${message}` : message)
    } finally {
      // Bajarilmaganlar tanlovda qoladi — foydalanuvchi qayta urinishi mumkin
      setSelectedIds((prev) => prev.filter((id) => !processed.has(id)))
      setIsBulkActionLoading(false)
    }
    if (processed.size > 0) onSuccess()
  }, [selectedIds])

  const handleArchive = useCallback(async (contact: Contact, onSuccess: () => void) => {
    const isArchived = !!contact.archivedAt
    try {
      await api.request(`/api/contacts/${contact.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ archived: !isArchived }),
      })
      toast.success(isArchived ? 'Mijoz tiklandi' : 'Mijoz arxivlandi')
      setSelectedIds((prev) => prev.filter((id) => id !== contact.id))
      onSuccess()
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Mijozni yangilashda xatolik')
    }
  }, [])

  const handleDelete = useCallback(async (contact: Contact, onSuccess: () => void) => {
    const name = contact.name || contact.email || contact.phone || 'Mijoz'
    const confirmed = await confirmAsync({
      title: "Mijozni o'chirish",
      message: `${name}ni savatchaga o'tkazishni xohlaysizmi? Administrator uni Savatcha bo'limidan tiklashi mumkin.`,
      confirmLabel: "O'chirish",
      cancelLabel: "Bekor qilish",
      variant: "destructive",
    })
    if (!confirmed) {
      return
    }
    try {
      await api.request(`/api/contacts/${contact.id}`, { method: 'DELETE' })
      toast.success('Mijoz savatchaga o\'tkazildi')
      setSelectedIds((prev) => prev.filter((id) => id !== contact.id))
      onSuccess()
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Mijozni o\'chirishda xatolik')
    }
  }, [confirmAsync])

  const handleBulkDelete = useCallback(async (onSuccess: () => void) => {
    const confirmed = await confirmAsync({
      title: "Mijozlarni ommaviy o'chirish",
      message: `${selectedIds.length} ta mijozni savatchaga o'tkazishni xohlaysizmi? Administrator ularni Savatcha bo'limidan tiklashi mumkin.`,
      confirmLabel: "O'chirish",
      cancelLabel: "Bekor qilish",
      variant: "destructive",
    })
    if (!confirmed) return
    await runBulkAction(
      { method: 'DELETE' },
      (count) => `${count} ta mijoz savatchaga o'tkazildi`,
      'Ommaviy o\'chirishda xatolik',
      onSuccess
    )
  }, [confirmAsync, runBulkAction, selectedIds.length])

  const handleBulkChangeOwner = useCallback((ownerId: string, onSuccess: () => void) =>
    runBulkAction(
      { method: 'PATCH', ownerId },
      (count) => `${count} ta mijozning mas'uli o'zgartirildi`,
      'Ommaviy tahrirlashda xatolik',
      onSuccess
    ), [runBulkAction])

  const handleExport = useCallback(async (filters?: ContactsExportFilters) => {
    try {
      // Eksport ro'yxatdagi joriy filtrlar bilan bajariladi (q, leadSourceId, includeArchived)
      const params = new URLSearchParams()
      if (filters) {
        if (filters.q) params.set('q', filters.q)
        if (filters.leadSourceId) params.set('leadSourceId', filters.leadSourceId)
        params.set('includeArchived', filters.includeArchived ? 'true' : 'false')
      }
      const query = params.toString()
      const res = await fetch(`/api/contacts/export${query ? `?${query}` : ''}`, { credentials: 'include' })
      if (res.ok) {
        const blob = await res.blob()
        const url = window.URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        // sv-SE — mahalliy sana YYYY-MM-DD ko'rinishida (toISOString tunda kechagi kunni beradi)
        a.download = `mijozlar-eksport-${new Date().toLocaleDateString('sv-SE')}.csv`
        document.body.appendChild(a)
        a.click()
        a.remove()
        window.URL.revokeObjectURL(url)
        toast.success('Eksport muvaffaqiyatli yakunlandi')
      } else if (res.status === 403) {
        toast.error("Mijozlarni eksport qilish uchun ruxsat yo'q")
      } else if (res.status === 429) {
        toast.error("Eksport limiti tugadi. Bir daqiqadan keyin qayta urinib ko'ring")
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
  return formatUzDate(dateStr, { year: true })
}
