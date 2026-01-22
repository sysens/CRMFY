'use client'

import React, { useEffect, useState } from 'react'
import { Plus, MoreHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'

import { ContactFilters } from '@/components/contacts/ContactFilters'
import { ContactForm } from '@/components/contacts/ContactForm'
import { ContactsTable } from '@/components/contacts/ContactsTable'
import {
  useContactsData,
  Contact,
  ContactFormState,
  CustomFieldValueType,
  buildCustomFieldState,
} from '@/components/contacts/hooks/useContactsData'

export const ListsPage = () => {
  const {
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
  } = useContactsData()

  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [submitting, setSubmitting] = useState(false)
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

  // Debounce search
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300)
    return () => clearTimeout(timer)
  }, [search])

  // Reset form when definitions load
  useEffect(() => {
    resetForm()
  }, [definitions])

  // Load contacts on filter change
  useEffect(() => {
    loadContacts(true, 0, debouncedSearch, includeArchived, selectedLeadSource)
  }, [debouncedSearch, includeArchived, selectedLeadSource, loadContacts])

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

  const handleDelete = async (contactId: string) => {
    if (!confirm('Bu kontaktni butunlay o\'chirmoqchimisiz? Bu amalni qaytarib bo\'lmaydi.')) return
    setSubmitting(true)
    setError(null)
    setMessage(null)
    try {
      const res = await fetch(`/api/contacts/${contactId}`, { method: 'DELETE' })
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

    const payload: Record<string, unknown> = {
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
      .filter((item): item is { fieldId: string; value: NonNullable<CustomFieldValueType> } => item !== null)

    if (customFields.length) payload.customFields = customFields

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

  return (
    <Card className="h-full flex flex-col overflow-hidden border-border bg-background">
      {/* Header */}
      <div className="h-14 border-b border-border flex items-center justify-between px-4 bg-card shrink-0">
        <ContactFilters
          search={search}
          setSearch={setSearch}
          includeArchived={includeArchived}
          setIncludeArchived={setIncludeArchived}
          selectedLeadSource={selectedLeadSource}
          setSelectedLeadSource={setSelectedLeadSource}
          leadSources={leadSources}
          total={total}
        />
        <div className="flex items-center gap-2">
          <div className="text-xs text-muted-foreground font-medium mr-2">{total} ta kontakt</div>
          <Button variant="ghost" size="icon" className="text-muted-foreground">
            <MoreHorizontal size={20} />
          </Button>
          <Button
            size="sm"
            className="font-bold uppercase tracking-wide gap-2 bg-blue-600 hover:bg-blue-700 text-white"
            onClick={resetForm}
            disabled={submitting}
          >
            <Plus size={16} />
            KONTAKT QO'SHISH
          </Button>
        </div>
      </div>

      {/* Form and Stats */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 p-4 bg-muted/30 border-b border-border">
        <div className="lg:col-span-2">
          <ContactForm
            form={form}
            setForm={setForm}
            definitions={definitions}
            leadSources={leadSources}
            editingId={editingId}
            submitting={submitting}
            error={error}
            message={message}
            onSubmit={handleSubmit}
            onCancel={resetForm}
            onArchive={(id) => handleArchive(id, true)}
          />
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
              <Button
                variant="outline"
                className="w-full h-10"
                onClick={() => loadContacts(true, 0, debouncedSearch, includeArchived, selectedLeadSource)}
              >
                Ma'lumotlarni yangilash
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Table */}
      <ContactsTable
        contacts={contacts}
        definitions={definitions}
        submitting={submitting}
        loading={loading}
        nextOffset={nextOffset}
        onEdit={startEdit}
        onArchive={handleArchive}
        onDelete={handleDelete}
        onLoadMore={() => loadContacts(false, nextOffset!, debouncedSearch, includeArchived, selectedLeadSource)}
      />
    </Card>
  )
}
