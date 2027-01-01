'use client'

import { useEffect, useMemo, useState } from 'react'
import { Loader2, X } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { ContactPicker } from '@/components/ui/ContactPicker'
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
  email?: string | null
  phone?: string | null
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
  const [contact, setContact] = useState<ContactOption | null>(null)
  const [universities, setUniversities] = useState<UniversityOption[]>([])
  const [universityDetails, setUniversityDetails] = useState<UniversityDetails | null>(null)
  const [universityId, setUniversityId] = useState('')
  const [programId, setProgramId] = useState('')
  const presetStatus = initialStatus ?? fallbackStatus
  const [status, setStatus] = useState<ApplicationStatusValue>(presetStatus)
  const [prevPresetStatus, setPrevPresetStatus] = useState(presetStatus)
  const [notes, setNotes] = useState('')
  const [isLoadingOptions, setIsLoadingOptions] = useState(true)
  const [isSaving, setIsSaving] = useState(false)

  const programs = useMemo(() => universityDetails?.programs ?? [], [universityDetails])

  if (presetStatus !== prevPresetStatus) {
    setPrevPresetStatus(presetStatus)
    setStatus(presetStatus)
  }

  useEffect(() => {
    void fetchUniversitiesForPreference()
      .then(setUniversities)
      .catch((error: unknown) => {
        toast.error(error instanceof Error ? error.message : "Ariza yaratish ma'lumotlarini yuklab bo'lmadi")
      })
      .finally(() => setIsLoadingOptions(false))
  }, [])

  const handleUniversityChange = (value: string) => {
    setUniversityId(value)
    setUniversityDetails(null)
    setProgramId('')
  }

  useEffect(() => {
    if (!universityId) return

    let isActive = true
    void fetchUniversityDetails(universityId)
      .then((details) => {
        if (!isActive) return
        setUniversityDetails(details)
      })
      .catch((error: unknown) => {
        if (!isActive) return
        setUniversityDetails(null)
        setProgramId('')
        toast.error(error instanceof Error ? error.message : "Universitet dasturlarini yuklab bo'lmadi")
      })

    return () => {
      isActive = false
    }
  }, [universityId])

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    if (!contact || !universityId || !programId) {
      toast.error("Mijoz, universitet va dastur tanlanishi kerak")
      return
    }

    setIsSaving(true)
    try {
      const response = await fetchWithCsrf('/api/applications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contactId: contact.id,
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
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Ariza yaratib bo'lmadi")
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent showCloseButton={false} className="max-w-xl gap-0 overflow-hidden p-0">
        <DialogHeader className="border-b border-border/70 px-6 py-5">
          <div className="flex items-center justify-between gap-3">
            <DialogTitle>
              Yangi ariza
            </DialogTitle>
            <Button variant="ghost" size="icon" onClick={onClose} aria-label="Yopish">
              <X size={20} />
            </Button>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          <div className="space-y-2">
            <label className="text-sm font-medium">Mijoz</label>
            <ContactPicker
              value={contact}
              onChange={setContact}
              placeholder="Ism, telefon yoki email bo'yicha qidiring"
              searchUrl="/api/applications/contacts"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <label htmlFor="application-university" className="text-sm font-medium">Universitet</label>
              <Select value={universityId || undefined} onValueChange={handleUniversityChange} disabled={isLoadingOptions}>
                <SelectTrigger id="application-university">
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
              <label htmlFor="application-program" className="text-sm font-medium">Dastur</label>
              <Select value={programId || undefined} onValueChange={setProgramId} disabled={!universityId || programs.length === 0}>
                <SelectTrigger id="application-program">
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
              <label htmlFor="application-status" className="text-sm font-medium">Bosqich</label>
              <Select value={status} onValueChange={(value) => setStatus(value as ApplicationStatusValue)}>
                <SelectTrigger id="application-status">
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
            <label htmlFor="application-notes" className="text-sm font-medium">Izoh</label>
            <Textarea
              id="application-notes"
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
