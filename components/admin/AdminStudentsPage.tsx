'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Filter,
  GraduationCap,
  Hourglass,
  Plane,
  Search,
  Users,
  XOctagon,
} from 'lucide-react'

import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { cn } from '@/lib/utils'

import { PipelineDistributionWidget } from '@/components/dashboard/widgets/PipelineDistributionWidget'

interface StudentRow {
  id: string
  applicationId: string
  contactId: string
  name: string
  email: string | null
  phone: string | null
  country: string | null
  universityId: string
  universityName: string
  programName: string
  status: ApplicationStatus
  visaStatus: VisaStatus | null
  ownerId: string | null
  ownerName: string | null
  ownerEmail: string | null
  createdAt: string
  updatedAt: string
}

type ApplicationStatus =
  | 'PREPARING'
  | 'DOCUMENTS_COLLECTING'
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'INTERVIEW_SCHEDULED'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'ENROLLED'
  | 'CANCELLED'

type VisaStatus =
  | 'NOT_STARTED'
  | 'DOCUMENTS_PREPARING'
  | 'APPOINTMENT_SCHEDULED'
  | 'SUBMITTED'
  | 'APPROVED'
  | 'REJECTED'

interface AdminStudentsResponse {
  students: StudentRow[]
  pagination: { page: number; limit: number; total: number; totalPages: number }
  stats: {
    total: number
    accepted: number
    processing: number
    rejected: number
    visaIssued: number
  }
  statusBreakdown: Array<{ status: ApplicationStatus; count: number }>
  countryBreakdown: Array<{ country: string; count: number }>
  universities: Array<{ id: string; name: string; country: string }>
}

const STATUS_STYLES: Record<ApplicationStatus, { label: string; className: string }> = {
  PREPARING: { label: 'Tayyorlovda', className: 'bg-blue-500/15 text-blue-500 border-blue-500/30' },
  DOCUMENTS_COLLECTING: { label: 'Hujjat to\'plamoqda', className: 'bg-amber-500/15 text-amber-500 border-amber-500/30' },
  SUBMITTED: { label: 'Topshirilgan', className: 'bg-sky-500/15 text-sky-500 border-sky-500/30' },
  UNDER_REVIEW: { label: 'Ko\'rib chiqilmoqda', className: 'bg-yellow-500/15 text-yellow-500 border-yellow-500/30' },
  INTERVIEW_SCHEDULED: { label: 'Suhbatga chaqirilgan', className: 'bg-violet-500/15 text-violet-500 border-violet-500/30' },
  ACCEPTED: { label: 'Qabul qilingan', className: 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30' },
  REJECTED: { label: 'Rad etilgan', className: 'bg-rose-500/15 text-rose-500 border-rose-500/30' },
  ENROLLED: { label: 'O\'qishga qabul', className: 'bg-emerald-600/15 text-emerald-600 border-emerald-600/30' },
  CANCELLED: { label: 'Bekor qilingan', className: 'bg-neutral-500/15 text-neutral-500 border-neutral-500/30' },
}

const COUNTRY_FLAGS: Record<string, string> = {
  Turkiya: '🇹🇷',
  AQSh: '🇺🇸',
  USA: '🇺🇸',
  'United States': '🇺🇸',
  'O\'zbekiston': '🇺🇿',
  Uzbekistan: '🇺🇿',
  Avstraliya: '🇦🇺',
  Australia: '🇦🇺',
  Kanada: '🇨🇦',
  Canada: '🇨🇦',
  Germaniya: '🇩🇪',
  Germany: '🇩🇪',
  Buyuk: '🇬🇧',
  UK: '🇬🇧',
  Britaniya: '🇬🇧',
}

const PIE_PALETTE = [
  '#10B981',
  '#F59E0B',
  '#0EA5E9',
  '#A78BFA',
  '#F43F5E',
  '#22C55E',
  '#FACC15',
  '#6366F1',
  '#94A3B8',
]

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('uz-UZ', { day: '2-digit', month: 'short', year: 'numeric' })
  } catch {
    return iso
  }
}

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .map((part) => part.charAt(0).toUpperCase())
    .slice(0, 2)
    .join('') || 'NA'
}

function buildQuery(params: {
  page: number
  limit: number
  q: string
  status: string
  universityId: string
}): string {
  const search = new URLSearchParams({
    page: String(params.page),
    limit: String(params.limit),
  })
  if (params.q.trim()) search.set('q', params.q.trim())
  if (params.status !== 'all') search.set('status', params.status)
  if (params.universityId !== 'all') search.set('universityId', params.universityId)
  return `/api/admin/students?${search.toString()}`
}

const LIMIT = 25

export function AdminStudentsPage() {
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [universityId, setUniversityId] = useState('all')
  const [page, setPage] = useState(1)
  const [data, setData] = useState<AdminStudentsResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 400)
    return () => clearTimeout(timer)
  }, [search])

  useEffect(() => {
    setPage(1)
  }, [debouncedSearch, status, universityId])

  const fetchData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const url = buildQuery({ page, limit: LIMIT, q: debouncedSearch, status, universityId })
      const res = await fetch(url, { credentials: 'include' })
      const body = await res.json().catch(() => ({})) as Partial<AdminStudentsResponse> & { error?: string }
      if (!res.ok) throw new Error(body.error || "Talabalarni yuklab bo'lmadi")
      setData(body as AdminStudentsResponse)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xatolik yuz berdi')
      setData(null)
    } finally {
      setLoading(false)
    }
  }, [debouncedSearch, page, status, universityId])

  useEffect(() => {
    void fetchData()
  }, [fetchData])

  const stats = data?.stats
  const pagination = data?.pagination

  const pieData = useMemo(() => {
    if (!data?.statusBreakdown.length) return []
    return data.statusBreakdown.map((row, index) => ({
      name: STATUS_STYLES[row.status]?.label || row.status,
      value: row.count,
      fill: PIE_PALETTE[index % PIE_PALETTE.length],
    }))
  }, [data?.statusBreakdown])

  const totalCountry = data?.countryBreakdown.reduce((sum, item) => sum + item.count, 0) ?? 0

  const clearFilters = () => {
    setSearch('')
    setStatus('all')
    setUniversityId('all')
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-neutral-950 dark:text-neutral-50">Talabalar</h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            Workspace bo&apos;yicha barcha talabalar va ariza jarayonlari (faqat administrator uchun)
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <StatCard
          loading={loading && !data}
          title="Jami talabalar"
          value={stats?.total ?? 0}
          icon={Users}
          tone="neutral"
        />
        <StatCard
          loading={loading && !data}
          title="Qabul qilingan"
          value={stats?.accepted ?? 0}
          icon={CheckCircle2}
          tone="positive"
        />
        <StatCard
          loading={loading && !data}
          title="Jarayonda"
          value={stats?.processing ?? 0}
          icon={Hourglass}
          tone="warning"
        />
        <StatCard
          loading={loading && !data}
          title="Rad etilgan"
          value={stats?.rejected ?? 0}
          icon={XOctagon}
          tone="negative"
        />
        <StatCard
          loading={loading && !data}
          title="Viza olingan"
          value={stats?.visaIssued ?? 0}
          icon={Plane}
          tone="positive"
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[280px]">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-neutral-500 dark:text-neutral-400" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Ism, telefon yoki email bo'yicha qidirish"
            className="h-9 pl-9"
          />
        </div>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="h-9 w-44">
            <SelectValue placeholder="Holat" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Barcha holatlar</SelectItem>
            {Object.entries(STATUS_STYLES).map(([key, meta]) => (
              <SelectItem key={key} value={key}>
                {meta.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={universityId} onValueChange={setUniversityId}>
          <SelectTrigger className="h-9 w-56">
            <SelectValue placeholder="Universitet" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Barcha universitetlar</SelectItem>
            {(data?.universities ?? []).map((u) => (
              <SelectItem key={u.id} value={u.id}>
                {u.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button variant="outline" size="sm" onClick={clearFilters} className="h-9 gap-1.5">
          <Filter className="size-4" /> Tozalash
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="h-full overflow-hidden border-border/70 bg-neutral-50/70 dark:bg-neutral-900/60 shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">Davlatlar bo&apos;yicha</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {data?.countryBreakdown.length ? (
              data.countryBreakdown.map((row, index) => {
                const percentage = totalCountry > 0 ? (row.count / totalCountry) * 100 : 0
                return (
                  <div key={row.country} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-1.5 text-neutral-700 dark:text-neutral-200">
                        <span>{COUNTRY_FLAGS[row.country] ?? '🌐'}</span>
                        {row.country}
                      </span>
                      <span className="text-neutral-500 dark:text-neutral-400 tabular-nums">
                        {Math.round(percentage)}% ({row.count})
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${Math.min(percentage, 100)}%`,
                          backgroundColor: PIE_PALETTE[index % PIE_PALETTE.length],
                        }}
                      />
                    </div>
                  </div>
                )
              })
            ) : (
              <div className="flex h-32 items-center justify-center text-sm text-neutral-500 dark:text-neutral-400">
                Ma&apos;lumot yo&apos;q
              </div>
            )}
          </CardContent>
        </Card>

        <div className="lg:col-span-2">
          <PipelineDistributionWidget
            data={pieData}
            className="h-full min-h-[200px]"
          />
        </div>
      </div>

      <Card className="overflow-hidden border-border/70 bg-neutral-50 dark:bg-neutral-900">
        <CardHeader className="border-b border-border/60 pb-3">
          <div className="flex items-center justify-between">
            <CardTitle className="text-sm font-semibold">Talabalar ro&apos;yxati</CardTitle>
            <Badge variant="secondary">{pagination?.total ?? 0} ta yozuv</Badge>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {error ? (
            <div className="m-4 rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </div>
          ) : null}
          <Table>
            <TableHeader>
              <TableRow className="border-border/60 bg-neutral-100/40 hover:bg-neutral-100/40 dark:bg-neutral-900/60 dark:hover:bg-neutral-900/60">
                <TableHead className="text-xs font-semibold uppercase">Talaba</TableHead>
                <TableHead className="text-xs font-semibold uppercase">Davlat</TableHead>
                <TableHead className="text-xs font-semibold uppercase">Universitet</TableHead>
                <TableHead className="text-xs font-semibold uppercase">Dastur</TableHead>
                <TableHead className="text-xs font-semibold uppercase">Holat</TableHead>
                <TableHead className="text-xs font-semibold uppercase">Mas&apos;ul xodim</TableHead>
                <TableHead className="text-xs font-semibold uppercase">So&apos;nggi yangilanish</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && !data ? (
                Array.from({ length: 6 }).map((_, index) => (
                  <TableRow key={`loading-${index}`}>
                    {Array.from({ length: 7 }).map((__, cellIndex) => (
                      <TableCell key={cellIndex}>
                        <Skeleton className="h-5 w-full" />
                      </TableCell>
                    ))}
                  </TableRow>
                ))
              ) : (data?.students ?? []).length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="py-12 text-center text-sm text-neutral-500 dark:text-neutral-400">
                    <GraduationCap className="mx-auto mb-2 size-8 opacity-40" />
                    Filtr bo&apos;yicha talabalar topilmadi.
                  </TableCell>
                </TableRow>
              ) : (
                (data?.students ?? []).map((student) => {
                  const statusStyle = STATUS_STYLES[student.status]
                  return (
                    <TableRow key={student.id} className="border-border/40">
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <Avatar className="size-8">
                            <AvatarFallback className="bg-orange-500/15 text-xs font-bold text-orange-500">
                              {getInitials(student.name)}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <div className="truncate text-sm font-medium">{student.name}</div>
                            <div className="truncate text-[11px] text-neutral-500 dark:text-neutral-400">
                              {student.email || student.phone || '—'}
                            </div>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="text-sm">
                        <span className="mr-1 text-base">{COUNTRY_FLAGS[student.country || ''] ?? '🌐'}</span>
                        {student.country ?? '—'}
                      </TableCell>
                      <TableCell className="text-sm">{student.universityName}</TableCell>
                      <TableCell className="text-sm text-neutral-700 dark:text-neutral-300">{student.programName}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className={cn('text-xs font-medium', statusStyle?.className)}>
                          {statusStyle?.label || student.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-sm text-neutral-700 dark:text-neutral-300">
                        {student.ownerName || student.ownerEmail || (
                          <span className="text-neutral-500/60 dark:text-neutral-400/60">—</span>
                        )}
                      </TableCell>
                      <TableCell className="text-sm text-neutral-500 dark:text-neutral-400">
                        {formatDate(student.updatedAt)}
                      </TableCell>
                    </TableRow>
                  )
                })
              )}
            </TableBody>
          </Table>

          {pagination && pagination.totalPages > 1 ? (
            <div className="flex items-center justify-between border-t border-border/60 px-4 py-3">
              <span className="text-xs text-neutral-500 dark:text-neutral-400">
                Sahifa {pagination.page} / {pagination.totalPages}
              </span>
              <div className="flex items-center gap-1">
                <Button
                  variant="outline"
                  size="icon"
                  className="size-8"
                  disabled={page <= 1 || loading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="size-4" />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  className="size-8"
                  disabled={page >= pagination.totalPages || loading}
                  onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                >
                  <ChevronRight className="size-4" />
                </Button>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  )
}

function StatCard({
  title,
  value,
  icon: Icon,
  tone,
  loading,
}: {
  title: string
  value: number
  icon: React.ComponentType<{ className?: string }>
  tone: 'positive' | 'negative' | 'warning' | 'neutral'
  loading?: boolean
}) {
  const colorClass =
    tone === 'positive'
      ? 'text-emerald-500'
      : tone === 'negative'
      ? 'text-rose-500'
      : tone === 'warning'
      ? 'text-amber-500'
      : 'text-neutral-500 dark:text-neutral-400'

  return (
    <Card className="border-border/70 bg-neutral-50/70 dark:bg-neutral-900/60 shadow-sm">
      <CardContent className="flex flex-col gap-1 p-4">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400">{title}</span>
          <Icon className={cn('size-4', colorClass)} />
        </div>
        {loading ? (
          <Skeleton className="h-7 w-16" />
        ) : (
          <span className="text-2xl font-semibold text-neutral-950 dark:text-neutral-50 tabular-nums">{value}</span>
        )}
      </CardContent>
    </Card>
  )
}
