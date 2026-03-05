'use client'

import { useState, useEffect } from 'react'
import { Search, Filter, FileText, Building2, User, Calendar, Eye } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent } from '@/components/ui/card'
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
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { toast } from 'sonner'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import { formatCurrencyValue } from '@/lib/currency'

const STATUS_LABELS: Record<string, { label: string; color: string }> = {
  PREPARING: { label: 'Tayyorlanmoqda', color: 'bg-gray-500' },
  DOCUMENTS_COLLECTING: { label: 'Hujjatlar yig\'ilmoqda', color: 'bg-yellow-500' },
  SUBMITTED: { label: 'Topshirildi', color: 'bg-blue-500' },
  UNDER_REVIEW: { label: 'Ko\'rib chiqilmoqda', color: 'bg-purple-500' },
  INTERVIEW_SCHEDULED: { label: 'Intervyu belgilandi', color: 'bg-indigo-500' },
  ACCEPTED: { label: 'Qabul qilindi', color: 'bg-green-500' },
  REJECTED: { label: 'Rad etildi', color: 'bg-red-500' },
  ENROLLED: { label: 'O\'qishga yozildi', color: 'bg-emerald-500' },
  CANCELLED: { label: 'Bekor qilindi', color: 'bg-gray-400' },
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

export default function ApplicationsSettings() {
  const [applications, setApplications] = useState<Application[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [selectedApp, setSelectedApp] = useState<Application | null>(null)
  const [pagination, setPagination] = useState({ page: 1, total: 0, totalPages: 0 })

  const fetchApplications = async () => {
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
  }

  useEffect(() => {
    fetchApplications()
  }, [pagination.page, statusFilter])

  const handleStatusUpdate = async (id: string, status: string) => {
    const res = await fetchWithCsrf(`/api/applications/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    })

    if (res.ok) {
      toast.success('Status yangilandi')
      fetchApplications()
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
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold">Arizalar</h2>
          <p className="text-sm text-muted-foreground">Universitetga topshirilgan arizalar</p>
        </div>
      </div>

      <div className="flex items-center gap-4">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Talaba yoki universitet bo'yicha qidirish..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-10"
          />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-[200px]">
            <Filter className="w-4 h-4 mr-2" />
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

      <div className="space-y-3">
        {filteredApplications.map((app) => (
          <Card key={app.id} className="hover:shadow-md transition-shadow cursor-pointer" onClick={() => setSelectedApp(app)}>
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <div className="p-2 bg-primary/10 rounded-lg">
                    <FileText className="w-5 h-5 text-primary" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <User className="w-4 h-4 text-muted-foreground" />
                      <span className="font-medium">{app.contact.name}</span>
                    </div>
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Building2 className="w-3 h-3" />
                      {app.university.name} - {app.program.name}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <Badge className={STATUS_LABELS[app.status]?.color || 'bg-gray-500'}>
                    {STATUS_LABELS[app.status]?.label || app.status}
                  </Badge>
                  <div className="text-sm text-muted-foreground flex items-center gap-1">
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
        <div className="text-center py-12 text-muted-foreground">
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
          <span className="text-sm text-muted-foreground">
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
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Ariza tafsilotlari</DialogTitle>
          </DialogHeader>
          {selectedApp && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <h4 className="text-sm font-medium text-muted-foreground mb-1">Talaba</h4>
                  <p className="font-medium">{selectedApp.contact.name}</p>
                  <p className="text-sm text-muted-foreground">{selectedApp.contact.email}</p>
                  {selectedApp.contact.phone && (
                    <p className="text-sm text-muted-foreground">{selectedApp.contact.phone}</p>
                  )}
                </div>
                <div>
                  <h4 className="text-sm font-medium text-muted-foreground mb-1">Universitet</h4>
                  <p className="font-medium">{selectedApp.university.name}</p>
                  <p className="text-sm text-muted-foreground">{selectedApp.university.city}</p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <h4 className="text-sm font-medium text-muted-foreground mb-1">Dastur</h4>
                  <p className="font-medium">{selectedApp.program.name}</p>
                  <Badge variant="outline">{selectedApp.program.degree}</Badge>
                </div>
                <div>
                  <h4 className="text-sm font-medium text-muted-foreground mb-1">Ariza statusi</h4>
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
              </div>

              {selectedApp.visaStatus && (
                <div>
                  <h4 className="text-sm font-medium text-muted-foreground mb-1">Viza statusi</h4>
                  <Badge variant="secondary">
                    {VISA_STATUS_LABELS[selectedApp.visaStatus] || selectedApp.visaStatus}
                  </Badge>
                </div>
              )}

              {selectedApp.payments.length > 0 && (
                <div>
                  <h4 className="text-sm font-medium text-muted-foreground mb-2">To'lovlar</h4>
                  <div className="space-y-2">
                    {selectedApp.payments.map(p => (
                      <div key={p.id} className="flex items-center justify-between p-2 bg-muted rounded">
                        <span className="text-sm">{p.paymentType}</span>
                        <div className="flex items-center gap-2">
                          <span className="font-medium">
                            {formatCurrencyValue(p.amount, p.currency, {
                              locale: 'uz-UZ',
                              minimumFractionDigits: 0,
                              maximumFractionDigits: 0,
                            })}
                          </span>
                          <Badge variant={p.status === 'PAID' ? 'default' : 'secondary'}>
                            {p.status}
                          </Badge>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {selectedApp.notes && (
                <div>
                  <h4 className="text-sm font-medium text-muted-foreground mb-1">Izohlar</h4>
                  <p className="text-sm">{selectedApp.notes}</p>
                </div>
              )}

              <div className="flex items-center gap-4 text-sm text-muted-foreground pt-4 border-t">
                <span>Yaratilgan: {new Date(selectedApp.createdAt).toLocaleDateString('uz')}</span>
                {selectedApp.submittedAt && (
                  <span>Topshirilgan: {new Date(selectedApp.submittedAt).toLocaleDateString('uz')}</span>
                )}
                {selectedApp.acceptedAt && (
                  <span>Qabul qilingan: {new Date(selectedApp.acceptedAt).toLocaleDateString('uz')}</span>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
