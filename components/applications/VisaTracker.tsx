'use client'

import { useState } from 'react'
import useSWR from 'swr'
import {
  Plane, Calendar, MapPin, Clock, Check, X, Plus, Loader2, AlertCircle, Pencil
} from 'lucide-react'

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { 
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter 
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { toast } from 'sonner'
import { fetchWithNetworkError } from '@/lib/client/error-handling'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import { VisaAppStatus } from '@/lib/shared/prisma-enums'
import { formatUzDate } from '@/lib/shared/uz-date'

interface VisaTrackerResponse {
  visaApplication: VisaApplication | null
}

interface ErrorPayload {
  error?: string
}

async function fetchVisaApplication(url: string): Promise<VisaTrackerResponse> {
  const response = await fetchWithNetworkError(url)
  if (!response.ok) {
    const payload = (await response.json().catch(() => ({ error: "Viza ma'lumotlari yuklanmadi" }))) as ErrorPayload
    throw new Error(payload.error || "Viza ma'lumotlari yuklanmadi")
  }

  return (await response.json()) as VisaTrackerResponse
}

export const STATUS_CONFIG: Record<VisaAppStatus, { label: string; color: string }> = {
  NOT_STARTED: { label: 'Boshlanmagan', color: 'bg-gray-500' },
  DOCUMENTS_PREPARING: { label: 'Hujjatlar tayyorlanmoqda', color: 'bg-yellow-500' },
  APPOINTMENT_PENDING: { label: 'Uchrashuv kutilmoqda', color: 'bg-orange-500' },
  APPOINTMENT_SCHEDULED: { label: 'Uchrashuv belgilandi', color: 'bg-orange-500' },
  SUBMITTED: { label: 'Topshirildi', color: 'bg-orange-500' },
  UNDER_REVIEW: { label: 'Ko\'rib chiqilmoqda', color: 'bg-orange-500' },
  ADDITIONAL_DOCS_REQUIRED: { label: 'Qo\'shimcha hujjat kerak', color: 'bg-amber-500' },
  APPROVED: { label: 'Tasdiqlandi', color: 'bg-green-500' },
  REJECTED: { label: 'Rad etildi', color: 'bg-red-500' },
}

interface VisaEvent {
  id: string
  type: string
  description: string
  createdAt: string
}

interface VisaApplication {
  id: string
  status: VisaAppStatus
  appointmentDate: string | null
  appointmentTime: string | null
  appointmentLocation: string | null
  submittedAt: string | null
  decisionDate: string | null
  visaNumber: string | null
  visaValidFrom: string | null
  visaValidTo: string | null
  rejectionReason: string | null
  notes: string | null
  events: VisaEvent[]
}

interface Props {
  applicationId: string
  canEdit: boolean
}

const EMPTY_FORM = {
  status: 'NOT_STARTED' as VisaAppStatus,
  appointmentDate: '',
  appointmentTime: '',
  appointmentLocation: '',
  visaNumber: '',
  visaValidFrom: '',
  visaValidTo: '',
  rejectionReason: '',
  notes: '',
}

// Sana UTC tushlik vaqti bilan saqlanadi: aks holda vaqt mintaqasi sabab bir kunga siljishi mumkin
const toIsoDate = (value: string) => (value ? `${value}T12:00:00.000Z` : null)
const toDateInput = (value: string | null) => value?.slice(0, 10) ?? ''

const SAVE_ERROR = "Viza ma'lumotlarini saqlab bo'lmadi"

export default function VisaTracker({ applicationId, canEdit }: Props) {
  const visaUrl = `/api/applications/${applicationId}/visa`
  const {
    data,
    error,
    isLoading,
    mutate: refreshVisa,
  } = useSWR<VisaTrackerResponse, Error>(visaUrl, fetchVisaApplication)

  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [isEventDialogOpen, setIsEventDialogOpen] = useState(false)
  const [saving, setSaving] = useState(false)

  const [form, setForm] = useState(EMPTY_FORM)

  const [eventForm, setEventForm] = useState({
    type: '',
    description: '',
  })

  const visaApplication: VisaApplication | null = data?.visaApplication ?? null

  const openDialog = () => {
    setForm(
      visaApplication
        ? {
            status: visaApplication.status,
            appointmentDate: toDateInput(visaApplication.appointmentDate),
            appointmentTime: visaApplication.appointmentTime ?? '',
            appointmentLocation: visaApplication.appointmentLocation ?? '',
            visaNumber: visaApplication.visaNumber ?? '',
            visaValidFrom: toDateInput(visaApplication.visaValidFrom),
            visaValidTo: toDateInput(visaApplication.visaValidTo),
            rejectionReason: visaApplication.rejectionReason ?? '',
            notes: visaApplication.notes ?? '',
          }
        : EMPTY_FORM
    )
    setIsDialogOpen(true)
  }

  const save = async (url: string, method: 'POST' | 'PATCH', body: object, successMessage: string) => {
    setSaving(true)
    try {
      const res = await fetchWithCsrf(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (res.status === 409) {
        // Hamkasb shu orada o'zgartirgan: oyna yopiladi, aks holda eski sanalar uning yozganini bosib ketadi
        const body = (await res.json().catch(() => null)) as { error?: string } | null
        toast.error(body?.error ?? SAVE_ERROR)
        setIsDialogOpen(false)
        void refreshVisa()
        return false
      }
      if (!res.ok) throw new Error(SAVE_ERROR)

      void refreshVisa()
      toast.success(successMessage)
      return true
    } catch {
      toast.error(SAVE_ERROR)
      return false
    } finally {
      setSaving(false)
    }
  }

  const handleSaveDetails = async () => {
    if (form.visaValidFrom && form.visaValidTo && form.visaValidTo < form.visaValidFrom) {
      toast.error("Viza tugash sanasi boshlanish sanasidan oldin bo'lishi mumkin emas")
      return
    }
    const details = {
      appointmentDate: toIsoDate(form.appointmentDate),
      appointmentTime: form.appointmentTime || null,
      appointmentLocation: form.appointmentLocation.trim() || null,
      notes: form.notes.trim() || null,
    }
    const saved = visaApplication
      ? await save(visaUrl, 'PATCH', {
          ...details,
          visaNumber: form.visaNumber.trim() || null,
          visaValidFrom: toIsoDate(form.visaValidFrom),
          visaValidTo: toIsoDate(form.visaValidTo),
          rejectionReason: form.rejectionReason.trim() || null,
        }, "Viza ma'lumotlari saqlandi")
      : await save(visaUrl, 'POST', { ...details, status: form.status }, 'Viza jarayoni boshlandi')
    if (saved) setIsDialogOpen(false)
  }

  const handleUpdateStatus = (status: VisaAppStatus) => save(visaUrl, 'PATCH', { status }, 'Status yangilandi')

  const handleAddEvent = async () => {
    if (await save(`${visaUrl}?action=add-event`, 'POST', eventForm, "Hodisa qo'shildi")) {
      setIsEventDialogOpen(false)
      setEventForm({ type: '', description: '' })
    }
  }

  if (isLoading) {
    return (
      <Card>
        <CardContent className="flex items-center justify-center py-8">
          <Loader2 className="w-6 h-6 animate-spin" />
        </CardContent>
      </Card>
    )
  }

  if (error) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center justify-center gap-3 py-8 text-center">
          <AlertCircle className="h-10 w-10 text-destructive" />
          <div className="space-y-1">
            <h3 className="font-medium">Viza ma&apos;lumotlari yuklanmadi</h3>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">{error.message}</p>
          </div>
          <Button variant="outline" size="sm" onClick={() => void refreshVisa()}>
            Qayta urinish
          </Button>
        </CardContent>
      </Card>
    )
  }

  const textField = (
    key: Exclude<keyof typeof EMPTY_FORM, 'status'>,
    label: string,
    type: 'text' | 'date' | 'time' = 'text'
  ) => (
    <div className="space-y-2">
      <Label htmlFor={`visa-${key}`}>{label}</Label>
      <Input
        id={`visa-${key}`}
        type={type}
        value={form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
      />
    </div>
  )

  const detailsDialog = (
    <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{visaApplication ? "Viza ma'lumotlari" : 'Viza jarayonini boshlash'}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          {!visaApplication && (
            <div className="space-y-2">
              <Label htmlFor="visa-status">Boshlang'ich status</Label>
              <Select
                value={form.status}
                onValueChange={(v) => setForm({ ...form, status: v as VisaAppStatus })}
              >
                <SelectTrigger id="visa-status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(STATUS_CONFIG).map(([key, { label }]) => (
                    <SelectItem key={key} value={key}>{label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            {textField('appointmentDate', 'Uchrashuv sanasi', 'date')}
            {textField('appointmentTime', 'Uchrashuv vaqti', 'time')}
          </div>
          {textField('appointmentLocation', 'Uchrashuv joyi')}
          {visaApplication?.status === 'APPROVED' && (
            <>
              {textField('visaNumber', 'Viza raqami')}
              <div className="grid gap-4 sm:grid-cols-2">
                {textField('visaValidFrom', 'Amal qilish boshlanishi', 'date')}
                {textField('visaValidTo', 'Amal qilish tugashi', 'date')}
              </div>
            </>
          )}
          {visaApplication?.status === 'REJECTED' && textField('rejectionReason', 'Rad etish sababi')}
          <div className="space-y-2">
            <Label htmlFor="visa-notes">Izoh</Label>
            <Textarea
              id="visa-notes"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Qo'shimcha ma'lumot"
              rows={2}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setIsDialogOpen(false)}>
            Bekor qilish
          </Button>
          <Button onClick={handleSaveDetails} disabled={saving}>
            {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
            {visaApplication ? 'Saqlash' : 'Boshlash'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )

  if (!visaApplication) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center justify-center py-8 text-center">
          <Plane className="w-12 h-12 text-neutral-500 dark:text-neutral-400 mb-4" />
          <h3 className="font-medium mb-2">Viza jarayoni boshlanmagan</h3>
          {canEdit && (
            <>
              <p className="text-sm text-neutral-500 dark:text-neutral-400 mb-4">
                Viza jarayonini boshlash uchun tugmani bosing
              </p>
              <Button onClick={openDialog}>
                <Plus className="w-4 h-4 mr-2" />
                Viza jarayonini boshlash
              </Button>
            </>
          )}
        </CardContent>
        {detailsDialog}
      </Card>
    )
  }

  const statusConfig = STATUS_CONFIG[visaApplication.status]

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <div>
          <CardTitle className="text-lg flex items-center gap-2">
            <Plane className="w-5 h-5" />
            Viza jarayoni
          </CardTitle>
        </div>
        <Badge className={statusConfig.color}>{statusConfig.label}</Badge>
      </CardHeader>
      <CardContent className="space-y-4">
        {canEdit && (
          <div className="space-y-2">
            <Label htmlFor="visa-current-status" className="text-sm">Statusni o'zgartirish</Label>
            <Select
              value={visaApplication.status}
              onValueChange={(v) => void handleUpdateStatus(v as VisaAppStatus)}
              disabled={saving}
            >
              <SelectTrigger id="visa-current-status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(STATUS_CONFIG).map(([key, { label }]) => (
                  <SelectItem key={key} value={key}>{label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button variant="outline" size="sm" onClick={openDialog}>
              <Pencil className="w-4 h-4 mr-2" />
              Uchrashuv va viza ma'lumotlari
            </Button>
          </div>
        )}

        {visaApplication.appointmentDate && (
          <div className="rounded-lg bg-orange-500/10 p-3">
            <div className="mb-1 flex items-center gap-2 text-orange-500">
              <Calendar className="w-4 h-4" />
              <span className="font-medium">Elchixona uchrashuvi</span>
            </div>
            <p className="text-sm">
              {formatUzDate(visaApplication.appointmentDate, { year: true })}
              {visaApplication.appointmentTime && ` - ${visaApplication.appointmentTime}`}
            </p>
            {visaApplication.appointmentLocation && (
              <p className="text-sm text-neutral-500 dark:text-neutral-400 flex items-center gap-1 mt-1">
                <MapPin className="w-3 h-3" />
                {visaApplication.appointmentLocation}
              </p>
            )}
          </div>
        )}

        {visaApplication.status === 'APPROVED' && visaApplication.visaNumber && (
          <div className="p-3 bg-green-50 dark:bg-green-900/20 rounded-lg">
            <div className="flex items-center gap-2 text-green-600 dark:text-green-400 mb-1">
              <Check className="w-4 h-4" />
              <span className="font-medium">Viza tasdiqlandi</span>
            </div>
            <p className="text-sm">Viza raqami: {visaApplication.visaNumber}</p>
            {visaApplication.visaValidFrom && visaApplication.visaValidTo && (
              <p className="text-sm text-neutral-500 dark:text-neutral-400">
                {formatUzDate(visaApplication.visaValidFrom, { year: true })} – {formatUzDate(visaApplication.visaValidTo, { year: true })}
              </p>
            )}
          </div>
        )}

        {visaApplication.status === 'REJECTED' && (
          <div className="p-3 bg-red-50 dark:bg-red-900/20 rounded-lg">
            <div className="flex items-center gap-2 text-red-600 dark:text-red-400 mb-1">
              <X className="w-4 h-4" />
              <span className="font-medium">Viza rad etildi</span>
            </div>
            {visaApplication.rejectionReason && (
              <p className="text-sm">{visaApplication.rejectionReason}</p>
            )}
          </div>
        )}

        {visaApplication.notes && <p className="whitespace-pre-wrap text-sm">{visaApplication.notes}</p>}

        <div className="pt-2">
          <div className="flex items-center justify-between mb-2">
            <h4 className="font-medium text-sm">Viza tarixi</h4>
            {canEdit && (
              <Button variant="ghost" size="sm" onClick={() => setIsEventDialogOpen(true)}>
                <Plus className="w-4 h-4 mr-1" />
                Hodisa qo'shish
              </Button>
            )}
          </div>
          
          {visaApplication.events.length === 0 ? (
            <p className="text-sm text-neutral-500 dark:text-neutral-400 text-center py-4">
              Hodisalar yo'q
            </p>
          ) : (
            <div className="space-y-2 max-h-[200px] overflow-y-auto">
              {visaApplication.events.map((event) => (
                <div key={event.id} className="flex items-start gap-2 p-2 border rounded text-sm">
                  <Clock className="w-4 h-4 text-neutral-500 dark:text-neutral-400 mt-0.5" />
                  <div className="flex-1">
                    <p className="font-medium">{event.type}</p>
                    <p className="text-neutral-500 dark:text-neutral-400">{event.description}</p>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                      {formatUzDate(event.createdAt, { year: true, time: true })}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </CardContent>

      {detailsDialog}

      <Dialog open={isEventDialogOpen} onOpenChange={setIsEventDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hodisa qo'shish</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="visa-event-type">Hodisa turi</Label>
              <Input
                id="visa-event-type"
                value={eventForm.type}
                onChange={(e) => setEventForm({ ...eventForm, type: e.target.value })}
                placeholder="Hujjat topshirildi"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="visa-event-description">Tavsif</Label>
              <Textarea
                id="visa-event-description"
                value={eventForm.description}
                onChange={(e) => setEventForm({ ...eventForm, description: e.target.value })}
                placeholder="Batafsil ma'lumot"
                rows={3}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsEventDialogOpen(false)}>
              Bekor qilish
            </Button>
            <Button 
              onClick={handleAddEvent} 
              disabled={!eventForm.type.trim() || !eventForm.description.trim() || saving}
            >
              {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Qo'shish
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
