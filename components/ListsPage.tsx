'use client'

import React, { useEffect, useMemo, useState } from 'react'
import { Search, Plus, MoreHorizontal, Loader2, Archive, Undo2, X, Trash2, Filter } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { MemberPicker } from '@/components/ui/MemberPicker'
import { cn } from '@/lib/utils'

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Checkbox } from "@/components/ui/checkbox"

type CustomFieldType =
  | 'text'
  | 'number'
  | 'date'
  | 'boolean'
  | 'single_select'
  | 'multi_select'
  | 'phone'
  | 'email'

interface CustomFieldDefinition {
  id: string
  key: string
  label: string
  type: CustomFieldType
  optionsJson?: string[] | null
  required: boolean
}

type CustomFieldValueType = string | number | boolean | string[] | null

interface CustomFieldValue {
  id: string
  fieldId: string
  value: CustomFieldValueType
  field: CustomFieldDefinition
}

interface ContactIdentity {
  id: string
  provider: string
  externalId: string
  username?: string | null
  phone?: string | null
}

interface Contact {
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

interface ContactFormState {
  name: string
  phone: string
  email: string
  owner: { id: string; name: string | null } | null
  leadSourceId: string
  customFieldValues: Record<string, CustomFieldValueType>
}

const getInitials = (name?: string | null) => {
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

const formatPhoneDisplay = (phone?: string | null) => {
  if (!phone) return '—'
  const digits = phone.replace(/\D/g, '')
  if (!digits) return phone
  const parts = [digits.slice(0, 3), digits.slice(3, 6), digits.slice(6, 10), digits.slice(10)].filter(Boolean)
  return `+${parts.join(' ')}` 
}

const formatCustomFieldValue = (cf: CustomFieldValue) => {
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

const buildCustomFieldState = (defs: CustomFieldDefinition[], contact?: Contact): Record<string, CustomFieldValueType> => {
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

export const ListsPage = () => {
  const [contacts, setContacts] = useState<Contact[]>([])
  const [total, setTotal] = useState(0)
  const [nextOffset, setNextOffset] = useState<number | null>(null)
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [loading, setLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [definitions, setDefinitions] = useState<CustomFieldDefinition[]>([])
  const [leadSources, setLeadSources] = useState<{ id: string; name: string }[]>([])
  const [editingId, setEditingId] = useState<string | null>(null)
  const [includeArchived, setIncludeArchived] = useState(false)
  const [selectedLeadSource, setSelectedLeadSource] = useState('all')
  const [form, setForm] = useState<ContactFormState>({
    name: '',
    phone: '',
    email: '',
    owner: null,
    leadSourceId: '',
    customFieldValues: {},
  })

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300)
    return () => clearTimeout(timer)
  }, [search])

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

  useEffect(() => {
    resetForm()
  }, [definitions])

  useEffect(() => {
    loadContacts(true, 0, debouncedSearch, includeArchived, selectedLeadSource)
  }, [debouncedSearch, includeArchived, selectedLeadSource])

  const resetForm = () => {
    setEditingId(null)
    setForm({
      name: '',
      phone: '',
      email: '',
      owner: null,
      leadSourceId: '',
      customFieldValues: buildCustomFieldState(definitions),
    })
  }

  const loadContacts = async (reset = false, offset = 0, searchValue = '', archived = false, source = 'all') => {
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
  }

  const handleDelete = async (contactId: string) => {
    if (!confirm('Bu kontaktni butunlay o\'chirmoqchimisiz? Bu amalni qaytarib bo\'lmaydi.')) return
    setSubmitting(true)
    setError(null)
    setMessage(null)
    try {
      const res = await fetch(`/api/contacts/${contactId}`, {
        method: 'DELETE',
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({})) as { error?: string }
        throw new Error(data.error || 'Kontaktni o\'chirishda xatolik')
      }
      await loadContacts(true, 0, debouncedSearch, includeArchived, selectedLeadSource)
      if (editingId === contactId) resetForm()
      setMessage('Kontakt o\'chirildi.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kontaktni o\'chirishda xatolik')
    } finally {
      setSubmitting(false)
    }
  }

  const handleArchive = async (contactId: string, archived: boolean) => {
    setSubmitting(true)
    setError(null)
    setMessage(null)
    try {
      const res = await fetch(`/api/contacts/${contactId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ archived }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({})) as { error?: string }
        throw new Error(data.error || 'Kontaktni yangilashda xatolik')
      }
      await loadContacts(true, 0, debouncedSearch, includeArchived, selectedLeadSource)
      if (editingId === contactId && archived) resetForm()
      setMessage(archived ? 'Kontakt arxivlandi.' : 'Kontakt tiklandi.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kontaktni yangilashda xatolik')
    } finally {
      setSubmitting(false)
    }
  }

  const handleSubmit = async () => {
    setSubmitting(true)
    setError(null)
    setMessage(null)

    interface ContactPayload {
      name?: string
      phone?: string
      email?: string
      ownerId: string | null
      leadSourceId: string | null
      customFields?: { fieldId: string; value: CustomFieldValueType }[]
    }

    const payload: ContactPayload = {
      name: form.name.trim() || undefined,
      phone: form.phone.trim() || undefined,
      email: form.email.trim() || undefined,
      ownerId: form.owner?.id || null,
      leadSourceId: form.leadSourceId || null,
    }

    const customFields = definitions
      .map((def) => {
        const raw = form.customFieldValues[def.id]
        if (def.type === 'multi_select') {
          const arr = Array.isArray(raw) ? raw.filter(Boolean) : raw ? [String(raw)] : []
          return arr.length ? { fieldId: def.id, value: arr } : null
        }
        if (def.type === 'number') {
          if (raw === '' || raw === undefined || raw === null) return null
          const num = Number(raw)
          if (Number.isNaN(num)) return null
          return { fieldId: def.id, value: num }
        }
        if (def.type === 'boolean') {
          return { fieldId: def.id, value: Boolean(raw) }
        }
        if (raw === '' || raw === undefined || raw === null) return null
        return { fieldId: def.id, value: raw }
      })
      .filter((item): item is { fieldId: string; value: string | number | boolean | string[] } => item !== null)

    if (customFields.length) payload.customFields = customFields as { fieldId: string; value: CustomFieldValueType }[]

    try {
      const endpoint = editingId ? `/api/contacts/${editingId}` : '/api/contacts'
      const method = editingId ? 'PATCH' : 'POST'
      const res = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({})) as { error?: string }
        throw new Error(data.error || 'Kontaktni saqlashda xatolik')
      }
      const data = await res.json() as { deduped?: boolean }
      await loadContacts(true, 0, debouncedSearch, includeArchived, selectedLeadSource)
      resetForm()
      setMessage(data?.deduped ? 'Kontakt mavjud yozuv bilan birlashtirildi.' : 'Kontakt saqlandi.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kontaktni saqlashda xatolik')
    } finally {
      setSubmitting(false)
    }
  }

  const startEdit = (contact: Contact) => {
    setEditingId(contact.id)
    setForm({
      name: contact.name || '',
      phone: contact.phone || '',
      email: contact.email || '',
      owner: contact.owner ? { id: contact.owner.id, name: contact.owner.name || null } : null,
      leadSourceId: contact.leadSource?.id || '',
      customFieldValues: buildCustomFieldState(definitions, contact),
    })
  }

  const customFieldColumns = useMemo(() => definitions.length > 0, [definitions])

  return (
    <Card className="h-full flex flex-col overflow-hidden border-border bg-background">
      <div className="h-14 border-b border-border flex items-center justify-between px-4 bg-card shrink-0">
        <div className="flex items-center gap-6 h-full">
          <h2 className="font-bold text-foreground uppercase tracking-wide text-sm">RO'YXATLAR / KONTAKTLAR</h2>
          <Separator orientation="vertical" className="h-6" />
          <div className="relative group">
            <Search className="absolute left-0 top-1/2 -translate-y-1/2 text-muted-foreground group-hover:text-foreground transition-colors" size={18} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Qidirish va filtr"
              className="pl-7 pr-4 py-1 text-sm bg-transparent border-none focus:outline-none focus:ring-0 placeholder-muted-foreground text-foreground w-64"
            />
          </div>
          <Separator orientation="vertical" className="h-6" />
          <div className="flex items-center gap-2">
            <Button
              variant={includeArchived ? 'default' : 'ghost'}
              size="sm"
              className="h-8 text-xs font-semibold gap-1.5"
              onClick={() => setIncludeArchived(!includeArchived)}
            >
              <Archive size={14} />
              {includeArchived ? 'BARCHA' : 'FAOL'}
            </Button>
            
            <Select value={selectedLeadSource} onValueChange={setSelectedLeadSource}>
              <SelectTrigger className="h-8 border-none bg-transparent text-xs font-semibold focus:ring-0 text-muted-foreground uppercase cursor-pointer w-[160px]">
                <SelectValue placeholder="BARCHA MANBALAR" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">BARCHA MANBALAR</SelectItem>
                {leadSources.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name.toUpperCase()}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="text-xs text-muted-foreground font-medium mr-2">{total} ta kontakt</div>
          <Button variant="ghost" size="icon" className="text-muted-foreground">
            <MoreHorizontal size={20} />
          </Button>
          <Button size="sm" className="font-bold uppercase tracking-wide gap-2 bg-blue-600 hover:bg-blue-700 text-white" onClick={resetForm} disabled={submitting}>
            <Plus size={16} />
            KONTAKT QO'SHISH
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 p-4 bg-muted/30 border-b border-border">
        <div className="lg:col-span-2 bg-card border border-border rounded-lg p-4 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <div className="font-semibold text-foreground text-sm">{editingId ? 'Kontaktni tahrirlash' : 'Kontakt yaratish'}</div>
            {editingId ? (
              <Button variant="ghost" size="sm" onClick={resetForm} className="text-muted-foreground">
                <X size={14} className="mr-1" /> Bekor qilish
              </Button>
            ) : null}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
            <Input
              placeholder="Ism"
              value={form.name}
              onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
              className="md:col-span-1"
            />
            <Input
              placeholder="Telefon"
              value={form.phone}
              onChange={(e) => setForm((prev) => ({ ...prev, phone: e.target.value }))}
              className="md:col-span-1"
            />
            <Input
              placeholder="Email"
              type="email"
              value={form.email}
              onChange={(e) => setForm((prev) => ({ ...prev, email: e.target.value }))}
              className="md:col-span-1"
            />
            <MemberPicker
              value={form.owner}
              onChange={(val) => setForm((prev) => ({ ...prev, owner: val }))}
              className="md:col-span-1"
            />
            <Select 
              value={form.leadSourceId} 
              onValueChange={(val) => setForm((prev) => ({ ...prev, leadSourceId: val }))}
            >
              <SelectTrigger className="md:col-span-1 bg-background border-border">
                <SelectValue placeholder="Manba..." />
              </SelectTrigger>
              <SelectContent>
                {leadSources.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {definitions.length ? (
            <div className="mt-4 space-y-3">
              <div className="text-xs font-semibold text-muted-foreground uppercase">Qo'shimcha maydonlar</div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {definitions.map((def) => {
                  const options = def.optionsJson || []
                  const value = form.customFieldValues[def.id]
                  if (def.type === 'boolean') {
                    return (
                      <div key={def.id} className="flex items-center gap-2">
                        <Checkbox
                          id={`cf-${def.id}`}
                          checked={Boolean(value)}
                          onCheckedChange={(checked) =>
                            setForm((prev) => ({
                              ...prev,
                              customFieldValues: { ...prev.customFieldValues, [def.id]: checked },
                            }))
                          }
                        />
                        <label htmlFor={`cf-${def.id}`} className="text-sm font-medium text-foreground cursor-pointer">
                          {def.label}
                        </label>
                      </div>
                    )
                  }
                  if (def.type === 'single_select') {
                    return (
                      <div key={def.id} className="flex flex-col gap-1 text-sm">
                        <span className="text-muted-foreground">{def.label}</span>
                        <Select 
                          value={typeof value === 'string' ? value : ''} 
                          onValueChange={(v) =>
                            setForm((prev) => ({
                              ...prev,
                              customFieldValues: { ...prev.customFieldValues, [def.id]: v },
                            }))
                          }
                        >
                          <SelectTrigger className="bg-background border-border h-10">
                            <SelectValue placeholder="Tanlang..." />
                          </SelectTrigger>
                          <SelectContent>
                            {options.map((opt) => (
                              <SelectItem key={opt} value={opt}>
                                {opt}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    )
                  }
                  if (def.type === 'multi_select') {
                    return (
                      <div key={def.id} className="flex flex-col gap-1 text-sm">
                        <span className="text-muted-foreground">{def.label}</span>
                        <Select
                          value={Array.isArray(value) && value.length > 0 ? value.join(',') : ''}
                          onValueChange={(v) => {
                            const current = Array.isArray(value) ? value : [];
                            const newValue = current.includes(v)
                              ? current.filter((x: string) => x !== v)
                              : [...current, v];
                            setForm((prev) => ({
                              ...prev,
                              customFieldValues: { ...prev.customFieldValues, [def.id]: newValue },
                            }))
                          }}
                        >
                          <SelectTrigger className="bg-background border-border min-h-[40px]">
                            <SelectValue placeholder="Tanlang...">
                              {Array.isArray(value) && value.length > 0 
                                ? `${value.length} ta tanlandi` 
                                : 'Tanlang...'}
                            </SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            {options.map((opt) => {
                              const isSelected = Array.isArray(value) && value.includes(opt);
                              return (
                                <SelectItem key={opt} value={opt} className={cn(isSelected && "bg-primary/10")}>
                                  <span className="flex items-center gap-2">
                                    <span className={cn("w-3 h-3 border rounded", isSelected ? "bg-primary border-primary" : "border-muted-foreground")} />
                                    {opt}
                                  </span>
                                </SelectItem>
                              );
                            })}
                          </SelectContent>
                        </Select>
                      </div>
                    )
                  }
                  return (
                    <div key={def.id} className="flex flex-col gap-1 text-sm">
                      <span className="text-muted-foreground">{def.label}</span>
                      <Input
                        type={def.type === 'date' ? 'date' : def.type === 'number' ? 'number' : 'text'}
                        value={typeof value === 'string' || typeof value === 'number' ? String(value) : ''}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            customFieldValues: { ...prev.customFieldValues, [def.id]: e.target.value },
                          }))
                        }
                      />
                    </div>
                  )
                })}
              </div>
            </div>
          ) : null}

          <div className="flex items-center gap-2 mt-4">
            <Button size="sm" onClick={handleSubmit} disabled={submitting} className="gap-2 bg-blue-600 hover:bg-blue-700 text-white">
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {editingId ? 'Saqlash' : 'Kontakt yaratish'}
            </Button>
            {editingId ? (
              <Button
                size="sm"
                variant="outline"
                className="gap-2"
                onClick={() => handleArchive(editingId, true)}
                disabled={submitting}
              >
                <Archive size={14} /> Arxivlash
              </Button>
            ) : null}
            {message ? <span className="text-xs text-green-600">{message}</span> : null}
            {error ? <span className="text-xs text-red-600">{error}</span> : null}
          </div>
        </div>

        <div className="bg-card border border-border rounded-lg p-4 shadow-sm">
          <div className="text-xs text-muted-foreground font-semibold uppercase mb-2">Segment statistikasi</div>
          <div className="space-y-3">
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">Segmentdagi jami</span>
              <span className="font-semibold text-foreground">{total}</span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">Faol</span>
              <span className="font-semibold text-green-600">
                {contacts.filter((c) => !c.archivedAt).length} / {contacts.length}
              </span>
            </div>
                <div className="pt-2">
                  <div className="text-[10px] text-muted-foreground uppercase font-bold mb-1">Amallar</div>
                  <Button variant="outline" className="w-full h-10" onClick={() => loadContacts(true, 0, debouncedSearch, includeArchived, selectedLeadSource)}>
                    Ma'lumotlarni yangilash
                  </Button>
                </div>

          </div>
        </div>
      </div>

      <div className="flex-1 overflow-auto bg-muted/10 p-4">
        <div className="[&>div]:rounded-sm [&>div]:border bg-card border-border">
          <Table>
            <TableHeader>
                <TableRow className="hover:bg-transparent border-border">
                  <TableHead className="w-12 text-center">
                    <Checkbox disabled className="translate-y-[2px]" />
                  </TableHead>
                  <TableHead>Ism</TableHead>
                  <TableHead>Manba</TableHead>
                  <TableHead>Mas'ul</TableHead>
                  <TableHead>Telefon / Email</TableHead>
                  {customFieldColumns ? <TableHead>Qo'shimcha maydonlar</TableHead> : null}
                  <TableHead className="w-28 text-right">Amallar</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {contacts.map((contact) => (
                  <TableRow
                    key={contact.id}
                    className={cn('hover:bg-accent/50 cursor-pointer border-border', contact.archivedAt && 'opacity-70')}
                    onClick={() => startEdit(contact)}
                  >
                    <TableCell className="text-center" onClick={(e) => e.stopPropagation()}>
                      <Checkbox 
                        checked={false} 
                        className="translate-y-[2px]"
                      />
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <Avatar className="h-8 w-8">
                          <AvatarImage src="" alt={contact.name || ''} />
                          <AvatarFallback className="text-xs bg-muted text-muted-foreground font-medium">
                            {getInitials(contact.name || '')}
                          </AvatarFallback>
                        </Avatar>
                        <div className="flex flex-col">
                          <span className="font-medium text-foreground hover:text-blue-600">{contact.name || 'Ismsiz'}</span>
                          {contact.archivedAt ? (
                            <span className="text-[11px] text-orange-500 font-semibold">Arxivlangan</span>
                          ) : null}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      {contact.leadSource ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded bg-muted text-muted-foreground text-[10px] font-medium uppercase tracking-wider">
                          {contact.leadSource.name}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <span className="text-sm text-foreground font-medium">
                        {contact.owner ? contact.owner.name || 'Agent' : <span className="text-muted-foreground">—</span>}
                      </span>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col text-xs gap-0.5">
                        {contact.phone ? (
                          <a href={`tel:${contact.phone}`} className="text-foreground hover:text-blue-600 hover:underline">
                            {formatPhoneDisplay(contact.phone)}
                          </a>
                        ) : null}
                        {contact.email ? (
                          <a href={`mailto:${contact.email}`} className="text-foreground hover:text-blue-600 hover:underline">
                            {contact.email}
                          </a>
                        ) : null}
                        {!contact.phone && !contact.email ? <span className="text-muted-foreground">—</span> : null}
                      </div>
                    </TableCell>

                  {customFieldColumns ? (
                    <TableCell>
                      <div className="flex flex-wrap gap-1 text-xs text-muted-foreground">
                        {definitions.map((def) => {
                          const cf = contact.customFields?.find((c) => c.fieldId === def.id)
                          if (!cf) return null
                          return (
                            <span key={def.id} className="bg-muted px-2 py-1 rounded">
                              {def.label}: {formatCustomFieldValue(cf)}
                            </span>
                          )
                        })}
                        {!contact.customFields?.length ? <span className="text-muted-foreground">—</span> : null}
                      </div>
                    </TableCell>
                  ) : null}
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-2">
                      <Button variant="ghost" size="sm" onClick={() => startEdit(contact)}>
                        Tahrirlash
                      </Button>
                      {contact.archivedAt ? (
                        <Button
                          variant="outline"
                          size="sm"
                          className="gap-1"
                          onClick={(e) => {
                            e.stopPropagation()
                            handleArchive(contact.id, false)
                          }}
                          disabled={submitting}
                        >
                          <Undo2 size={14} /> Tiklash
                        </Button>
                      ) : (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="gap-1"
                          onClick={(e) => {
                            e.stopPropagation()
                            handleArchive(contact.id, true)
                          }}
                          disabled={submitting}
                        >
                          <Archive size={14} /> Arxiv
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        className="gap-1 text-destructive hover:text-destructive hover:bg-destructive/10"
                        onClick={(e) => {
                          e.stopPropagation()
                          handleDelete(contact.id)
                        }}
                        disabled={submitting}
                      >
                        <Trash2 size={14} /> O'chirish
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="flex items-center justify-between mt-4 text-xs text-muted-foreground">
            <div>{contacts.length} ta kontakt ko'rsatilmoqda</div>
            <div className="flex items-center gap-2">
              {loading ? (
                <div className="flex items-center gap-2 text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Yuklanmoqda...
                </div>
              ) : null}
              {nextOffset !== null ? (
                <Button size="sm" variant="outline" onClick={() => loadContacts(false, nextOffset, debouncedSearch, includeArchived, selectedLeadSource)}>
                  Yana yuklash
                </Button>
              ) : null}
            </div>
          </div>
        </div>
    </Card>
  )
}
