'use client'

import { useState } from 'react'
import { FileText, FolderUp, StickyNote, UserRound, X } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { MemberPicker } from '@/components/ui/MemberPicker'
import { RandevuPdfUpload, type ExtractedData } from '@/components/shared/RandevuPdfUpload'
import { SaveToggle } from '@/components/ui/save-toggle'
import { StackingTabs } from '@/components/ui/stacking-tabs'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import { useWorkspaceSettings } from '@/lib/client/hooks/use-workspace-settings'
import type { ApplicationStatus } from '@/lib/shared/prisma-enums'
import type { ApplicationBoardItem } from './application-board-types'

interface ApplicationStatusOption {
  color: string
  status: ApplicationStatus
  title: string
}

interface ApplicationDetailModalProps {
  application: ApplicationBoardItem
  onClose: () => void
  onUpdated: () => Promise<void> | void
  statusOptions: ApplicationStatusOption[]
}

function formatDate(value: string | null): string {
  if (!value) return 'Kiritilmagan'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Kiritilmagan'
  return date.toLocaleDateString('uz-UZ')
}

export function ApplicationDetailModal({
  application,
  onClose,
  onUpdated,
  statusOptions,
}: ApplicationDetailModalProps) {
  const [status, setStatus] = useState<ApplicationStatus>(application.status)
  const [notes, setNotes] = useState(application.notes ?? '')
  const [mentionMember, setMentionMember] = useState<{ id: string; name: string | null } | null>(null)
  const [activeTab, setActiveTab] = useState<'info' | 'notes' | 'documents'>('info')
  const { isEnabled } = useWorkspaceSettings()
  const randevuEnabled = isEnabled('tr_residence')
  const [isSaving, setIsSaving] = useState(false)
  const selectedStatus = statusOptions.find((option) => option.status === status)

  const handleSave = async () => {
    setIsSaving(true)
    try {
      const response = await fetchWithCsrf(`/api/applications/${application.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          notes: notes.trim() || null,
          status,
        }),
      })
      const body = (await response.json().catch(() => ({}))) as { error?: string }
      if (!response.ok) {
        throw new Error(body.error || "Ariza ma'lumotlarini saqlab bo'lmadi")
      }

      await onUpdated()
      toast.success("Ariza ma'lumotlari saqlandi")
      onClose()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Ariza ma'lumotlarini saqlab bo'lmadi")
    } finally {
      setIsSaving(false)
    }
  }

  const handleRandevuDataExtracted = async (data: ExtractedData) => {
    const contactId = application.contact.id
    try {
      const response = await fetchWithCsrf(`/api/contacts/${contactId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          randevuDocumentNumber: data.documentNumber,
          randevuEmail: data.email,
          randevuPhone: data.phone,
          randevuRegistrationNumber: data.registrationNumber,
        }),
      })
      const body = (await response.json().catch(() => ({}))) as { error?: string }
      if (!response.ok) throw new Error(body.error || "Randevu ma'lumotlarini saqlab bo'lmadi")
      toast.success("Randevu ma'lumotlari saqlandi")
      await onUpdated()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Randevu ma'lumotlarini saqlab bo'lmadi")
    }
  }

  const handleMentionMember = (member: { id: string; name: string | null } | null) => {
    setMentionMember(null)
    if (!member) return

    const label = member.name?.trim() || 'Xodim'
    setNotes((current) => {
      const separator = current.length > 0 && !current.endsWith(' ') ? ' ' : ''
      return `${current}${separator}@[${label}](${member.id}) `
    })
  }

  return (
    <Dialog open onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="flex h-[calc(100vh-1rem)] max-h-[calc(100vh-1rem)] w-[calc(100vw-1rem)] max-w-none flex-col gap-0 overflow-hidden rounded-2xl border-neutral-200/70 bg-neutral-50/90 p-0 shadow-2xl backdrop-blur-2xl dark:border-neutral-800/80 dark:bg-neutral-950/90 sm:!max-w-[calc(100vw-1rem)]"
      >
        <DialogTitle className="sr-only">{application.contact.name || 'Ariza tafsilotlari'}</DialogTitle>
        <DialogDescription className="sr-only">
          Hujjat arizasi statusi, universiteti, dasturi va izohlarini boshqarish oynasi.
        </DialogDescription>

        <div className="flex items-center justify-between border-b border-neutral-200/70 bg-neutral-100/65 px-6 py-4 dark:border-neutral-800/80 dark:bg-neutral-900/65">
          <div className="flex min-w-0 items-center gap-3">
            <div className="rounded-xl bg-orange-400/12 p-2 text-orange-500">
              <FileText className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-base font-bold text-neutral-950 dark:text-neutral-50">
                {application.contact.name || 'Nomsiz mijoz'}
              </h2>
              <p className="truncate text-xs text-neutral-500 dark:text-neutral-400">
                {application.university.name} - {application.program.name}
              </p>
            </div>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} className="rounded-full">
            <X className="h-5 w-5" />
          </Button>
        </div>

        <div className="border-b border-neutral-200/70 px-6 py-3 dark:border-neutral-800/80">
          <StackingTabs
            activeValue={activeTab}
            onValueChange={setActiveTab}
            items={[
              { value: 'info', label: "Ma'lumotlar", icon: <FileText className="h-4 w-4" /> },
              { value: 'notes', label: 'Eslatmalar', icon: <StickyNote className="h-4 w-4" /> },
              { value: 'documents', label: 'Hujjatlar', icon: <FolderUp className="h-4 w-4" /> },
            ]}
          />
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 md:p-5">
          {activeTab === 'info' ? (
            <>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-border/70 bg-neutral-50/72 dark:bg-neutral-900/60 p-4 shadow-sm backdrop-blur">
              <div className="mb-3 flex items-center gap-2 text-sm font-bold text-neutral-950 dark:text-neutral-50">
                <UserRound className="h-4 w-4 text-orange-500" />
                Mijoz
              </div>
              <div className="space-y-2 text-sm text-neutral-500 dark:text-neutral-400">
                <p>{application.contact.name || 'Nomsiz mijoz'}</p>
                <p>{application.contact.phone || 'Telefon kiritilmagan'}</p>
                <p>{application.contact.email || 'Email kiritilmagan'}</p>
              </div>
            </div>

            <div className="rounded-2xl border border-border/70 bg-neutral-50/72 dark:bg-neutral-900/60 p-4 shadow-sm backdrop-blur">
              <div className="mb-3 text-sm font-bold text-neutral-950 dark:text-neutral-50">Ariza holati</div>
              <div className="space-y-3">
                <Select value={status} onValueChange={(value) => setStatus(value as ApplicationStatus)}>
                  <SelectTrigger className="h-10 rounded-xl bg-neutral-50/80 dark:bg-neutral-950/80">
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
                <div className="flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: selectedStatus?.color ?? '#94a3b8' }}
                  />
                  <span>{selectedStatus?.title ?? "Noma'lum bosqich"}</span>
                </div>
              </div>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <InfoTile label="Yaratilgan" value={formatDate(application.createdAt)} />
            <InfoTile label="Topshirilgan" value={formatDate(application.submittedAt)} />
            <InfoTile label="Qabul qilingan" value={formatDate(application.acceptedAt)} />
          </div>
            </>
          ) : null}

          {activeTab === 'notes' ? (
          <div className="rounded-2xl border border-border/70 bg-neutral-50/72 dark:bg-neutral-900/60 p-4 shadow-sm backdrop-blur">
            <label className="mb-2 block text-sm font-bold text-neutral-950 dark:text-neutral-50">Izoh</label>
            <MemberPicker
              value={mentionMember}
              onChange={handleMentionMember}
              placeholder="@ xodimni belgilang"
              purpose="mentions"
              className="mb-3 max-w-xs"
            />
            <Textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Ariza bo'yicha izoh yozing..."
              className="min-h-32 resize-none rounded-xl bg-neutral-50/80 dark:bg-neutral-950/80"
            />
          </div>
          ) : null}

          {activeTab === 'documents' ? (
            <div className="rounded-2xl border border-neutral-200/70 bg-neutral-50/72 p-4 shadow-sm backdrop-blur-xl dark:border-neutral-800/80 dark:bg-neutral-900/62">
              <h3 className="text-sm font-bold text-neutral-950 dark:text-neutral-50">Randevu faylini yuklash</h3>
              <p className="mb-4 mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                Randevu PDF fayli shu ariza kontaktiga biriktiriladi.
              </p>
              {randevuEnabled ? (
                <RandevuPdfUpload variant="full" onDataExtracted={handleRandevuDataExtracted} />
              ) : (
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  &quot;Turkiya yashash ruxsatnomasi&quot; moduli yoqilmagan. Uni Sozlamalar → Modullar bo&apos;limidan yoqish mumkin.
                </p>
              )}
            </div>
          ) : null}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-neutral-200/70 bg-neutral-50/86 px-6 py-3 backdrop-blur dark:border-neutral-800/80 dark:bg-neutral-950/86">
          <Button variant="outline" onClick={onClose} disabled={isSaving}>
            Bekor
          </Button>
          <SaveToggle disabled={isSaving} loading={isSaving} onClick={handleSave} />
        </div>
      </DialogContent>
    </Dialog>
  )
}

function InfoTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-neutral-200/70 bg-neutral-50/72 p-4 shadow-sm backdrop-blur-xl dark:border-neutral-800/80 dark:bg-neutral-900/62">
      <div className="text-[11px] font-bold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">{label}</div>
      <div className="mt-1 text-sm font-semibold text-neutral-950 dark:text-neutral-50">{value}</div>
    </div>
  )
}
