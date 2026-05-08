'use client'

import { useState } from 'react'
import useSWR, { mutate } from 'swr'
import { 
  Calendar, Clock, Check, AlertTriangle, Plus, Loader2, Trash2 
} from 'lucide-react'

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { useConfirmDialog } from '@/components/ui/confirm-dialog'
import { 
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter 
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { toast } from 'sonner'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import { DeadlineType } from '@/lib/shared/prisma-enums'

interface DeadlineTrackerResponse {
  deadlines: Deadline[]
}

interface ErrorPayload {
  error?: string
}

async function fetchDeadlines(url: string): Promise<DeadlineTrackerResponse> {
  const response = await fetch(url)
  if (!response.ok) {
    const payload = (await response.json().catch(() => ({ error: "Muddatlar yuklanmadi" }))) as ErrorPayload
    throw new Error(payload.error || "Muddatlar yuklanmadi")
  }

  return (await response.json()) as DeadlineTrackerResponse
}

const TYPE_CONFIG: Record<DeadlineType, { label: string; color: string }> = {
  APPLICATION_DEADLINE: { label: 'Ariza muddati', color: 'bg-orange-500' },
  DOCUMENT_DEADLINE: { label: 'Hujjat muddati', color: 'bg-yellow-500' },
  VISA_APPOINTMENT: { label: 'Viza uchrashvi', color: 'bg-orange-500' },
  PAYMENT_DUE: { label: 'To\'lov muddati', color: 'bg-green-500' },
  ENROLLMENT_DEADLINE: { label: 'Ro\'yxatdan o\'tish', color: 'bg-orange-500' },
  OTHER: { label: 'Boshqa', color: 'bg-gray-500' },
}

interface Deadline {
  id: string
  type: DeadlineType
  title: string
  dueDate: string
  description: string | null
  isCompleted: boolean
  completedAt: string | null
}

interface Props {
  applicationId: string
}

export default function DeadlineTracker({ applicationId }: Props) {
  const { confirmAsync } = useConfirmDialog()
  const {
    data,
    error,
    isLoading,
    mutate: refreshDeadlines,
  } = useSWR<DeadlineTrackerResponse, Error>(`/api/applications/${applicationId}/deadlines`, fetchDeadlines)
  
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  
  const [form, setForm] = useState({
    type: 'OTHER' as DeadlineType,
    title: '',
    dueDate: '',
    description: '',
  })

  const deadlines: Deadline[] = data?.deadlines || []

  const now = new Date()
  const upcomingDeadlines = deadlines.filter(d => !d.isCompleted && new Date(d.dueDate) > now)
  const overdueDeadlines = deadlines.filter(d => !d.isCompleted && new Date(d.dueDate) <= now)
  const completedDeadlines = deadlines.filter(d => d.isCompleted)

  const handleCreate = async () => {
    setSaving(true)
    try {
      const res = await fetchWithCsrf(`/api/applications/${applicationId}/deadlines`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          dueDate: new Date(form.dueDate).toISOString(),
        }),
      })
      
      if (res.ok) {
        mutate(`/api/applications/${applicationId}/deadlines`)
        setIsDialogOpen(false)
        setForm({ type: 'OTHER', title: '', dueDate: '', description: '' })
        toast.success('Muddat qo\'shildi')
      }
    } finally {
      setSaving(false)
    }
  }

  const handleToggle = async (id: string, isCompleted: boolean) => {
    await fetchWithCsrf(`/api/applications/${applicationId}/deadlines?deadlineId=${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isCompleted: !isCompleted }),
    })
    mutate(`/api/applications/${applicationId}/deadlines`)
    toast.success(isCompleted ? 'Muddat qayta ochildi' : 'Muddat bajarildi')
  }

  const handleDelete = async (id: string) => {
    const confirmed = await confirmAsync({
      title: "Muddatni o'chirish",
      message: "Muddatni o'chirishni xohlaysizmi?",
      confirmLabel: "O'chirish",
      cancelLabel: "Bekor qilish",
      variant: "destructive",
    })
    if (!confirmed) return
    
    await fetchWithCsrf(`/api/applications/${applicationId}/deadlines?deadlineId=${id}`, {
      method: 'DELETE',
    })
    mutate(`/api/applications/${applicationId}/deadlines`)
    toast.success('Muddat o\'chirildi')
  }

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr)
    const diff = Math.ceil((date.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
    
    if (diff < 0) return `${Math.abs(diff)} kun o'tgan`
    if (diff === 0) return 'Bugun'
    if (diff === 1) return 'Ertaga'
    if (diff <= 7) return `${diff} kun qoldi`
    return date.toLocaleDateString('uz')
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
          <AlertTriangle className="h-10 w-10 text-destructive" />
          <div className="space-y-1">
            <h3 className="font-medium">Muddatlar yuklanmadi</h3>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">{error.message}</p>
          </div>
          <Button variant="outline" size="sm" onClick={() => void refreshDeadlines()}>
            Qayta urinish
          </Button>
        </CardContent>
      </Card>
    )
  }

  const DeadlineItem = ({ deadline }: { deadline: Deadline }) => {
    const config = TYPE_CONFIG[deadline.type]
    const isOverdue = !deadline.isCompleted && new Date(deadline.dueDate) <= now
    
    return (
      <div className={`flex items-center gap-3 p-3 border rounded-lg ${
        deadline.isCompleted ? 'bg-neutral-200/50 dark:bg-neutral-800/50' : isOverdue ? 'border-red-300 bg-red-50 dark:bg-red-900/20' : ''
      }`}>
        <Checkbox
          checked={deadline.isCompleted}
          onCheckedChange={() => handleToggle(deadline.id, deadline.isCompleted)}
        />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <p className={`font-medium text-sm ${deadline.isCompleted ? 'line-through text-neutral-500 dark:text-neutral-400' : ''}`}>
              {deadline.title}
            </p>
            <Badge variant="outline" className="text-xs">
              {config.label}
            </Badge>
          </div>
          {deadline.description && (
            <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">{deadline.description}</p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <span className={`text-xs ${isOverdue ? 'text-red-600 font-medium' : 'text-neutral-500 dark:text-neutral-400'}`}>
            {formatDate(deadline.dueDate)}
          </span>
          <Button 
            variant="ghost" 
            size="icon" 
            className="h-7 w-7"
            onClick={() => handleDelete(deadline.id)}
          >
            <Trash2 className="w-3 h-3 text-destructive" />
          </Button>
        </div>
      </div>
    )
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <div>
          <CardTitle className="text-lg flex items-center gap-2">
            <Calendar className="w-5 h-5" />
            Muhim muddatlar
          </CardTitle>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
            {upcomingDeadlines.length} ta kutilmoqda, {completedDeadlines.length} ta bajarilgan
          </p>
        </div>
        <Button size="sm" onClick={() => setIsDialogOpen(true)}>
          <Plus className="w-4 h-4 mr-1" />
          Qo'shish
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {overdueDeadlines.length > 0 && (
          <div>
            <div className="flex items-center gap-2 mb-2 text-red-600">
              <AlertTriangle className="w-4 h-4" />
              <span className="text-sm font-medium">Muddati o'tgan ({overdueDeadlines.length})</span>
            </div>
            <div className="space-y-2">
              {overdueDeadlines.map(d => <DeadlineItem key={d.id} deadline={d} />)}
            </div>
          </div>
        )}

        {upcomingDeadlines.length > 0 && (
          <div>
            <div className="mb-2 flex items-center gap-2 text-orange-500">
              <Clock className="w-4 h-4" />
              <span className="text-sm font-medium">Kelayotgan muddatlar ({upcomingDeadlines.length})</span>
            </div>
            <div className="space-y-2">
              {upcomingDeadlines.map(d => <DeadlineItem key={d.id} deadline={d} />)}
            </div>
          </div>
        )}

        {completedDeadlines.length > 0 && (
          <div>
            <div className="flex items-center gap-2 mb-2 text-green-600">
              <Check className="w-4 h-4" />
              <span className="text-sm font-medium">Bajarilgan ({completedDeadlines.length})</span>
            </div>
            <div className="space-y-2">
              {completedDeadlines.map(d => <DeadlineItem key={d.id} deadline={d} />)}
            </div>
          </div>
        )}

        {deadlines.length === 0 && (
          <div className="text-center py-8 text-neutral-500 dark:text-neutral-400">
            Muddatlar yo'q
          </div>
        )}
      </CardContent>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Yangi muddat</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Muddat turi</Label>
              <Select
                value={form.type}
                onValueChange={(v) => setForm({ ...form, type: v as DeadlineType })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(TYPE_CONFIG).map(([key, { label }]) => (
                    <SelectItem key={key} value={key}>{label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Sarlavha</Label>
              <Input
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="Hujjatlarni topshirish"
              />
            </div>
            <div className="space-y-2">
              <Label>Muddat sanasi</Label>
              <Input
                type="datetime-local"
                value={form.dueDate}
                onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>Izoh</Label>
              <Textarea
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Qo'shimcha ma'lumot"
                rows={2}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsDialogOpen(false)}>
              Bekor qilish
            </Button>
            <Button onClick={handleCreate} disabled={!form.title || !form.dueDate || saving}>
              {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Qo'shish
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
