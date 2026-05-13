'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Loader2, X } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import {
  fetchUniversitiesForPreference,
  fetchUniversityDetails,
  type ProgramOption,
  type UniversityDetails,
  type UniversityOption,
} from '@/lib/client/entity-preferences'
import { ApplicationStatus, type ApplicationStatus as ApplicationStatusValue } from '@/lib/shared/prisma-enums'

interface ApplicationStatusOption {
  color: string
  status: ApplicationStatusValue
  title: string
}

interface ContactOption {
  id: string
  name: string | null
  email: string | null
  phone: string | null
}

interface ContactsResponse {
  contacts?: ContactOption[]
  error?: string
}

interface ApiErrorResponse {
  error?: string
}

interface CreateApplicationModalProps {
  initialStatus?: ApplicationStatusValue | null
  onClose: () => void
  onCreated: () => Promise<void> | void
  statusOptions: ApplicationStatusOption[]
}

async function fetchContactOptions(): Promise<ContactOption[]> {
  const response = await fetch('/api/contacts?limit=100', {
    credentials: 'include',
    cache: 'no-store',
  })
  const body = (await response.json().catch((): ContactsResponse => ({}))) as ContactsResponse

  if (!response.ok) {
    throw new Error(body.error || "Mijozlar ro'yxatini yuklab bo'lmadi")
  }

  return Array.isArray(body.contacts) ? body.contacts : []
}

function formatContactLabel(contact: ContactOption): string {
  const name = contact.name?.trim() || contact.phone || contact.email || 'Nomsiz mijoz'
  const subtitle = [contact.phone, contact.email].filter(Boolean).join(' / ')
  return subtitle ? `${name} - ${subtitle}` : name
}

function formatProgramLabel(program: ProgramOption): string {
  return program.degree ? `${program.name} (${program.degree})` : program.name
}

export function CreateApplicationModal({
  initialStatus,
  onClose,
  onCreated,
  statusOptions,
}: CreateApplicationModalProps) {
  const statusPreset = Boolean(initialStatus)
  const fallbackStatus = statusOptions[0]?.status ?? ApplicationStatus.PREPARING
  const [contacts, setContacts] = useState<ContactOption[]>([])
  const [universities, setUniversities] = useState<UniversityOption[]>([])
  const [universityDetails, setUniversityDetails] = useState<UniversityDetails | null>(null)
  const [contactId, setContactId] = useState('')
  const [universityId, setUniversityId] = useState('')
  const [programId, setProgramId] = useState('')
  const [status, setStatus] = useState<ApplicationStatusValue>(initialStatus ?? fallbackStatus)
  const [notes, setNotes] = useState('')
  const [isLoadingOptions, setIsLoadingOptions] = useState(true)
  const [isSaving, setIsSaving] = useState(false)

  const programs = useMemo(() => universityDetails?.programs ?? [], [universityDetails])

  useEffect(() => {
    setStatus(initialStatus ?? fallbackStatus)
  }, [fallbackStatus, initialStatus])

  const loadOptions = useCallback(async () => {
    setIsLoadingOptions(true)
    try {
      const [nextContacts, nextUniversities] = await Promise.all([
        fetchContactOptions(),
        fetchUniversitiesForPreference(),
      ])
      setContacts(nextContacts)
      setUniversities(nextUniversities)
    } catch {
      toast.error("Ariza yaratish ma'lumotlarini yuklab bo'lmadi")
    } finally {
      setIsLoadingOptions(false)
    }
  }, [])

  useEffect(() => {
    void loadOptions()
  }, [loadOptions])

  useEffect(() => {
    if (!universityId) {
      setUniversityDetails(null)
      setProgramId('')
      return
    }

    setUniversityDetails(null)
    setProgramId('')
    let isActive = true
    void fetchUniversityDetails(universityId)
      .then((details) => {
        if (!isActive) return
        setUniversityDetails(details)
      })
      .catch(() => {
        if (!isActive) return
        setUniversityDetails(null)
        setProgramId('')
        toast.error("Universitet dasturlarini yuklab bo'lmadi")
      })

    return () => {
      isActive = false
    }
  }, [universityId])

  useEffect(() => {
    if (!programId || programs.length === 0) return
    if (!programs.some((program) => program.id === programId)) {
      setProgramId('')
    }
  }, [programId, programs])

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    if (!contactId || !universityId || !programId) {
      toast.error("Mijoz, universitet va dastur tanlanishi kerak")
      return
    }

    setIsSaving(true)
    try {
      const response = await fetchWithCsrf('/api/applications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contactId,
          universityId,
          programId,
          status,
          notes: notes.trim() || null,
        }),
      })
      const body = (await response.json().catch((): ApiErrorResponse => ({}))) as ApiErrorResponse
      if (!response.ok) {
        throw new Error(body.error || "Ariza yaratib bo'lmadi")
      }

      toast.success('Yangi ariza yaratildi')
      await onCreated()
      onClose()
    } catch {
      toast.error("Ariza yaratib bo'lmadi")
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent showCloseButton={false} className="max-w-xl overflow-hidden rounded-xl border-border/80 p-0 shadow-xl">
        <DialogHeader className="border-b border-border/70 px-6 py-5">
          <div className="flex items-center justify-between gap-3">
            <DialogTitle className="text-lg font-bold text-neutral-950 dark:text-neutral-50">
              Yangi ariza
            </DialogTitle>
            <Button variant="ghost" size="icon" onClick={onClose} aria-label="Yopish">
              <X size={20} />
            </Button>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          <div className="space-y-2">
            <label className="text-xs font-bold uppercase text-neutral-500 dark:text-neutral-400">Mijoz</label>
            <Select value={contactId || undefined} onValueChange={setContactId} disabled={isLoadingOptions}>
              <SelectTrigger className="h-10">
                <SelectValue placeholder="Mijozni tanlang" />
              </SelectTrigger>
              <SelectContent>
                {contacts.map((contact) => (
                  <SelectItem key={contact.id} value={contact.id}>
                    {formatContactLabel(contact)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <label className="text-xs font-bold uppercase text-neutral-500 dark:text-neutral-400">Universitet</label>
              <Select value={universityId || undefined} onValueChange={setUniversityId} disabled={isLoadingOptions}>
                <SelectTrigger className="h-10">
                  <SelectValue placeholder="Universitetni tanlang" />
                </SelectTrigger>
                <SelectContent>
                  {universities.map((university) => (
                    <SelectItem key={university.id} value={university.id}>
                      {university.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <label className="text-xs font-bold uppercase text-neutral-500 dark:text-neutral-400">Dastur</label>
              <Select value={programId || undefined} onValueChange={setProgramId} disabled={!universityId || programs.length === 0}>
                <SelectTrigger className="h-10">
                  <SelectValue placeholder="Dasturni tanlang" />
                </SelectTrigger>
                <SelectContent>
                  {programs.map((program) => (
                    <SelectItem key={program.id} value={program.id}>
                      {formatProgramLabel(program)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {!statusPreset ? (
            <div className="space-y-2">
              <label className="text-xs font-bold uppercase text-neutral-500 dark:text-neutral-400">Bosqich</label>
              <Select value={status} onValueChange={(value) => setStatus(value as ApplicationStatusValue)}>
                <SelectTrigger className="h-10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {statusOptions.map((option) => (
                    <SelectItem key={option.status} value={option.status}>
                      {option.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          <div className="space-y-2">
            <label className="text-xs font-bold uppercase text-neutral-500 dark:text-neutral-400">Izoh</label>
            <Textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Ariza bo'yicha izoh"
              className="min-h-24 resize-none"
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-border/70 pt-4">
            <Button type="button" variant="outline" onClick={onClose} disabled={isSaving}>
              Bekor qilish
            </Button>
            <Button type="submit" disabled={isSaving || isLoadingOptions}>
              {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Yaratish
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
