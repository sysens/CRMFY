'use client'

import { useCallback, useEffect, useState } from 'react'
import { Search, Filter, FileText, Building2, User, Calendar, Eye } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'
import { toast } from 'sonner'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import { useWorkspaceSettings } from '@/lib/client/hooks/use-workspace-settings'
import { formatCurrencyValue } from '@/lib/currency'

const STATUS_LABELS: Record<string, { label: string; color: string }> = {
  PREPARING: { label: 'Tayyorlanmoqda', color: 'bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-500/20' },
  DOCUMENTS_COLLECTING: { label: 'Hujjatlar yig\'ilmoqda', color: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20' },
  SUBMITTED: { label: 'Topshirildi', color: 'border-orange-500/20 bg-orange-500/10 text-orange-500' },
  UNDER_REVIEW: { label: 'Ko\'rib chiqilmoqda', color: 'bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-500/20' },
  INTERVIEW_SCHEDULED: { label: 'Intervyu belgilandi', color: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/20' },
  ACCEPTED: { label: 'Qabul qilindi', color: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20' },
  REJECTED: { label: 'Rad etildi', color: 'bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/20' },
  ENROLLED: { label: 'O\'qishga yozildi', color: 'bg-teal-500/10 text-teal-700 dark:text-teal-300 border-teal-500/20' },
  CANCELLED: { label: 'Bekor qilindi', color: 'bg-neutral-200 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400 border-border' },
}

const VISA_STATUS_LABELS: Record<string, string> = {
  NOT_STARTED: 'Boshlanmagan',
  DOCUMENTS_PREPARING: 'Hujjatlar tayyorlanmoqda',
  APPOINTMENT_SCHEDULED: 'Uchrashuv belgilandi',
  SUBMITTED: 'Topshirildi',
  APPROVED: 'Tasdiqlandi',
  REJECTED: 'Rad etildi',
}

interface Application {
  id: string
  status: string
  visaStatus: string | null
  notes: string | null
  createdAt: string
  submittedAt: string | null
  acceptedAt: string | null
  contact: { id: string; name: string; email: string; phone: string | null }
  university: { id: string; name: string; city: string }
  program: { id: string; name: string; degree: string }
  payments: Array<{
    id: string
    amount: number
    currency: string
    paymentType: string
    status: string
  }>
}

/**
 * Arizalar (universitet hujjatlari) — "education" moduliga tegishli.
 * Modul o'chiq bo'lsa hech narsa ko'rsatilmaydi va API so'rovi yuborilmaydi.
 */
export default function ApplicationsSettings() {
  const { isEnabled, isLoading } = useWorkspaceSettings()
  if (isLoading || !isEnabled('education')) return null
  return <ApplicationsSettingsContent />
}

function ApplicationsSettingsContent() {
  const [applications, setApplications] = useState<Application[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [selectedApp, setSelectedApp] = useState<Application | null>(null)
  const [pagination, setPagination] = useState({ page: 1, total: 0, totalPages: 0 })

  const fetchApplications = useCallback(async () => {
    try {
      const params = new URLSearchParams({ page: String(pagination.page), limit: '20' })
      if (statusFilter !== 'all') params.set('status', statusFilter)
      
      const res = await fetch(`/api/applications?${params}`)
      const data = await res.json()
      setApplications(data.applications || [])
      setPagination({ page: data.page, total: data.total, totalPages: data.totalPages })
    } catch {
      toast.error('Arizalarni yuklashda xatolik')
    } finally {
      setLoading(false)
    }
  }, [pagination.page, statusFilter])

  useEffect(() => {
    void fetchApplications()
  }, [fetchApplications])

  const handleStatusUpdate = async (id: string, status: string) => {
    const res = await fetchWithCsrf(`/api/applications/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    })

    if (res.ok) {
      toast.success('Status yangilandi')
      void fetchApplications()
      if (selectedApp?.id === id) {
        const updated = await res.json()
        setSelectedApp(updated.application)
      }
    } else {
      toast.error('Xatolik yuz berdi')
    }
  }

  const filteredApplications = applications.filter(app =>
    app.contact.name.toLowerCase().includes(search.toLowerCase()) ||
    app.university.name.toLowerCase().includes(search.toLowerCase())
  )

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="space-y-2">
            <Skeleton className="h-6 w-32" />
            <Skeleton className="h-4 w-64" />
          </div>
        </div>
        <div className="flex items-center gap-4">
          <Skeleton className="h-10 flex-1" />
          <Skeleton className="h-10 w-[200px]" />
        </div>
        <div className="space-y-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <Skeleton key={index} className="h-20 w-full" />
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <Card className="border-border/70 bg-neutral-50/85 dark:bg-neutral-900/65 shadow-none">
        <CardHeader className="space-y-4">
          <div>
            <CardTitle>Arizalar</CardTitle>
            <CardDescription>Universitetga topshirilgan arizalarni izlash, filtrlash va nazorat qilish.</CardDescription>
          </div>
          <div className="flex flex-col gap-4 md:flex-row">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-neutral-500 dark:text-neutral-400" />
              <Input
                placeholder="Talaba yoki universitet bo'yicha qidirish..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-10"
              />
            </div>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-full md:w-[220px]">
                <Filter className="mr-2 h-4 w-4" />
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Barcha statuslar</SelectItem>
                {Object.entries(STATUS_LABELS).map(([key, { label }]) => (
                  <SelectItem key={key} value={key}>{label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
      </Card>

      <div className="space-y-3">
        {filteredApplications.map((app) => (
          <Card key={app.id} className="cursor-pointer border-border/70 bg-neutral-50/85 dark:bg-neutral-900/65 shadow-none transition-colors hover:bg-neutral-200 dark:bg-neutral-800/20" onClick={() => setSelectedApp(app)}>
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <div className="p-2 bg-orange-500/10 rounded-lg">
                    <FileText className="w-5 h-5 text-orange-500" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <User className="w-4 h-4 text-neutral-500 dark:text-neutral-400" />
                      <span className="font-medium">{app.contact.name}</span>
                    </div>
                    <div className="flex items-center gap-2 text-sm text-neutral-500 dark:text-neutral-400">
                      <Building2 className="w-3 h-3" />
                      {app.university.name} - {app.program.name}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <Badge variant="outline" className={STATUS_LABELS[app.status]?.color || 'bg-neutral-200 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400 border-border'}>
                    {STATUS_LABELS[app.status]?.label || app.status}
                  </Badge>
                  <div className="text-sm text-neutral-500 dark:text-neutral-400 flex items-center gap-1">
                    <Calendar className="w-3 h-3" />
                    {new Date(app.createdAt).toLocaleDateString('uz')}
                  </div>
                  <Button variant="ghost" size="icon">
                    <Eye className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {filteredApplications.length === 0 && (
        <div className="text-center py-12 text-neutral-500 dark:text-neutral-400">
          Arizalar topilmadi
        </div>
      )}

      {pagination.totalPages > 1 && (
        <div className="flex items-center justify-center gap-2">
          <Button 
            variant="outline" 
            disabled={pagination.page === 1}
            onClick={() => setPagination(p => ({ ...p, page: p.page - 1 }))}
          >
            Oldingi
          </Button>
          <span className="text-sm text-neutral-500 dark:text-neutral-400">
            {pagination.page} / {pagination.totalPages}
          </span>
          <Button 
            variant="outline"
            disabled={pagination.page === pagination.totalPages}
            onClick={() => setPagination(p => ({ ...p, page: p.page + 1 }))}
          >
            Keyingi
          </Button>
        </div>
      )}

      <Dialog open={!!selectedApp} onOpenChange={() => setSelectedApp(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Ariza tafsilotlari</DialogTitle>
            <DialogDescription>Talaba, universitet, to&apos;lov va status ma&apos;lumotlari.</DialogDescription>
          </DialogHeader>
          {selectedApp && (
            <ScrollArea className="max-h-[70vh] pr-4">
              <div className="space-y-4">
                <div className="grid gap-4 md:grid-cols-2">
                  <Card className="border-border/70 bg-neutral-200/15 dark:bg-neutral-800/15 shadow-none">
                    <CardHeader className="pb-3">
                      <CardTitle className="text-base">Talaba</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-1 text-sm">
                      <p className="font-medium">{selectedApp.contact.name}</p>
                      <p className="text-neutral-500 dark:text-neutral-400">{selectedApp.contact.email}</p>
                      {selectedApp.contact.phone ? <p className="text-neutral-500 dark:text-neutral-400">{selectedApp.contact.phone}</p> : null}
                    </CardContent>
                  </Card>
                  <Card className="border-border/70 bg-neutral-200/15 dark:bg-neutral-800/15 shadow-none">
                    <CardHeader className="pb-3">
                      <CardTitle className="text-base">Universitet</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-1 text-sm">
                      <p className="font-medium">{selectedApp.university.name}</p>
                      <p className="text-neutral-500 dark:text-neutral-400">{selectedApp.university.city}</p>
                      <p className="font-medium">{selectedApp.program.name}</p>
                      <Badge variant="outline">{selectedApp.program.degree}</Badge>
                    </CardContent>
                  </Card>
                </div>

                <Card className="border-border/70 bg-neutral-50/85 dark:bg-neutral-900/65 shadow-none">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base">Statuslar</CardTitle>
                  </CardHeader>
                  <CardContent className="grid gap-4 md:grid-cols-2">
                    <div className="space-y-2">
                      <p className="text-sm font-medium text-neutral-500 dark:text-neutral-400">Ariza statusi</p>
                      <Select
                        value={selectedApp.status}
                        onValueChange={(v) => handleStatusUpdate(selectedApp.id, v)}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {Object.entries(STATUS_LABELS).map(([key, { label }]) => (
                            <SelectItem key={key} value={key}>{label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <p className="text-sm font-medium text-neutral-500 dark:text-neutral-400">Viza statusi</p>
                      {selectedApp.visaStatus ? (
                        <Badge variant="outline">{VISA_STATUS_LABELS[selectedApp.visaStatus] || selectedApp.visaStatus}</Badge>
                      ) : (
                        <p className="text-sm text-neutral-500 dark:text-neutral-400">Belgilanmagan</p>
                      )}
                    </div>
                  </CardContent>
                </Card>

                {selectedApp.payments.length > 0 ? (
                  <Card className="border-border/70 bg-neutral-50/85 dark:bg-neutral-900/65 shadow-none">
                    <CardHeader className="pb-3">
                      <CardTitle className="text-base">To&apos;lovlar</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      {selectedApp.payments.map((payment) => (
                        <div key={payment.id} className="flex items-center justify-between rounded-xl border border-border/70 bg-neutral-200/15 dark:bg-neutral-800/15 px-3 py-3">
                          <span className="text-sm">{payment.paymentType}</span>
                          <div className="flex items-center gap-2">
                            <span className="font-medium">
                              {formatCurrencyValue(payment.amount, payment.currency, {
                                locale: 'uz-UZ',
                                minimumFractionDigits: 0,
                                maximumFractionDigits: 0,
                              })}
                            </span>
                            <Badge variant={payment.status === 'PAID' ? 'default' : 'secondary'}>
                              {payment.status}
                            </Badge>
                          </div>
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                ) : null}

                {selectedApp.notes ? (
                  <Card className="border-border/70 bg-neutral-50/85 dark:bg-neutral-900/65 shadow-none">
                    <CardHeader className="pb-3">
                      <CardTitle className="text-base">Izohlar</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <p className="text-sm">{selectedApp.notes}</p>
                    </CardContent>
                  </Card>
                ) : null}

                <Separator />
                <div className="flex flex-wrap gap-4 text-sm text-neutral-500 dark:text-neutral-400">
                  <span>Yaratilgan: {new Date(selectedApp.createdAt).toLocaleDateString('uz')}</span>
                  {selectedApp.submittedAt ? <span>Topshirilgan: {new Date(selectedApp.submittedAt).toLocaleDateString('uz')}</span> : null}
                  {selectedApp.acceptedAt ? <span>Qabul qilingan: {new Date(selectedApp.acceptedAt).toLocaleDateString('uz')}</span> : null}
                </div>
              </div>
            </ScrollArea>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
