'use client'

import { useState } from 'react'
import useSWR, { mutate } from 'swr'
import { 
  Plane, Calendar, MapPin, Clock, Check, X, Plus, Loader2, AlertCircle 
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
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import { VisaAppStatus } from '@/lib/shared/prisma-enums'

interface VisaTrackerResponse {
  visaApplication: VisaApplication | null
}

interface ErrorPayload {
  error?: string
}

async function fetchVisaApplication(url: string): Promise<VisaTrackerResponse> {
  const response = await fetch(url)
  if (!response.ok) {
    const payload = (await response.json().catch(() => ({ error: "Viza ma'lumotlari yuklanmadi" }))) as ErrorPayload
    throw new Error(payload.error || "Viza ma'lumotlari yuklanmadi")
  }

  return (await response.json()) as VisaTrackerResponse
}

const STATUS_CONFIG: Record<VisaAppStatus, { label: string; color: string }> = {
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
}

export default function VisaTracker({ applicationId }: Props) {
  const {
    data,
    error,
    isLoading,
    mutate: refreshVisa,
  } = useSWR<VisaTrackerResponse, Error>(`/api/applications/${applicationId}/visa`, fetchVisaApplication)
  
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [isEventDialogOpen, setIsEventDialogOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  
  const [form, setForm] = useState({
    status: 'NOT_STARTED' as VisaAppStatus,
    appointmentDate: '',
    appointmentTime: '',
    appointmentLocation: '',
    notes: '',
  })

  const [eventForm, setEventForm] = useState({
    type: '',
    description: '',
  })

  const visaApplication: VisaApplication | null = data?.visaApplication ?? null

  const handleCreateVisa = async () => {
    setSaving(true)
    try {
      const res = await fetchWithCsrf(`/api/applications/${applicationId}/visa`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          appointmentDate: form.appointmentDate || null,
        }),
      })
      
      if (res.ok) {
        mutate(`/api/applications/${applicationId}/visa`)
        setIsDialogOpen(false)
        toast.success('Viza jarayoni boshlandi')
      }
    } finally {
      setSaving(false)
    }
  }

  const handleUpdateStatus = async (status: VisaAppStatus) => {
    const res = await fetchWithCsrf(`/api/applications/${applicationId}/visa`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    })
    
    if (res.ok) {
      mutate(`/api/applications/${applicationId}/visa`)
      toast.success('Status yangilandi')
    }
  }

  const handleAddEvent = async () => {
    setSaving(true)
    try {
      const res = await fetchWithCsrf(`/api/applications/${applicationId}/visa?action=add-event`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(eventForm),
      })
      
      if (res.ok) {
        mutate(`/api/applications/${applicationId}/visa`)
        setIsEventDialogOpen(false)
        setEventForm({ type: '', description: '' })
        toast.success('Hodisa qo\'shildi')
      }
    } finally {
      setSaving(false)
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

  if (!visaApplication) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center justify-center py-8 text-center">
          <Plane className="w-12 h-12 text-neutral-500 dark:text-neutral-400 mb-4" />
          <h3 className="font-medium mb-2">Viza jarayoni boshlanmagan</h3>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 mb-4">
            Viza jarayonini boshlash uchun tugmani bosing
          </p>
          <Button onClick={() => setIsDialogOpen(true)}>
            <Plus className="w-4 h-4 mr-2" />
            Viza jarayonini boshlash
          </Button>
        </CardContent>

        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Viza jarayonini boshlash</DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label>Boshlang'ich status</Label>
                <Select
                  value={form.status}
                  onValueChange={(v) => setForm({ ...form, status: v as VisaAppStatus })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(STATUS_CONFIG).map(([key, { label }]) => (
                      <SelectItem key={key} value={key}>{label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Izoh</Label>
                <Textarea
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
              <Button onClick={handleCreateVisa} disabled={saving}>
                {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                Boshlash
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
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
        <div className="space-y-2">
          <Label className="text-sm">Statusni o'zgartirish</Label>
          <Select
            value={visaApplication.status}
            onValueChange={handleUpdateStatus}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(STATUS_CONFIG).map(([key, { label }]) => (
                <SelectItem key={key} value={key}>{label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {visaApplication.appointmentDate && (
          <div className="rounded-lg bg-orange-500/10 p-3">
            <div className="mb-1 flex items-center gap-2 text-orange-500">
              <Calendar className="w-4 h-4" />
              <span className="font-medium">Elchixona uchrashvi</span>
            </div>
            <p className="text-sm">
              {new Date(visaApplication.appointmentDate).toLocaleDateString('uz')}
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
                {new Date(visaApplication.visaValidFrom).toLocaleDateString('uz')} - {new Date(visaApplication.visaValidTo).toLocaleDateString('uz')}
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

        <div className="pt-2">
          <div className="flex items-center justify-between mb-2">
            <h4 className="font-medium text-sm">Viza tarixi</h4>
            <Button variant="ghost" size="sm" onClick={() => setIsEventDialogOpen(true)}>
              <Plus className="w-4 h-4 mr-1" />
              Hodisa qo'shish
            </Button>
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
                      {new Date(event.createdAt).toLocaleString('uz')}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </CardContent>

      <Dialog open={isEventDialogOpen} onOpenChange={setIsEventDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hodisa qo'shish</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Hodisa turi</Label>
              <Input
                value={eventForm.type}
                onChange={(e) => setEventForm({ ...eventForm, type: e.target.value })}
                placeholder="Hujjat topshirildi"
              />
            </div>
            <div className="space-y-2">
              <Label>Tavsif</Label>
              <Textarea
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
              disabled={!eventForm.type || !eventForm.description || saving}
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
