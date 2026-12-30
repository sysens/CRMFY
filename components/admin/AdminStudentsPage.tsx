'use client'

import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, ChevronLeft, ChevronRight, Filter, GraduationCap, Hourglass, Plane, Search, Users, XOctagon } from 'lucide-react'

import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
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
import { fetchWithNetworkError } from '@/lib/client/error-handling'
import {
  APPLICATION_WORKFLOW_STAGE_DEFINITIONS,
  getApplicationWorkflowStageDefinition,
} from '@/lib/shared/application-workflow'
import { resolveCountry } from '@/lib/shared/countries'
import { formatUzDate } from '@/lib/shared/uz-date'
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
    /** Arizasi bor kontaktlar soni; qolgan ko'rsatkichlar arizalarni sanaydi */
    students: number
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

const STATUS_STYLES: Record<ApplicationStatus, string> = {
  PREPARING: 'bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30',
  DOCUMENTS_COLLECTING: 'bg-amber-500/15 text-amber-800 dark:text-amber-400 border-amber-500/30',
  SUBMITTED: 'bg-sky-500/15 text-sky-700 dark:text-sky-400 border-sky-500/30',
  UNDER_REVIEW: 'bg-yellow-500/15 text-yellow-800 dark:text-yellow-400 border-yellow-500/30',
  INTERVIEW_SCHEDULED: 'bg-violet-500/15 text-violet-700 dark:text-violet-400 border-violet-500/30',
  ACCEPTED: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30',
  REJECTED: 'bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/30',
  ENROLLED: 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-400 border-emerald-600/30',
  CANCELLED: 'bg-neutral-500/15 text-neutral-600 dark:text-neutral-400 border-neutral-500/30',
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
  return formatUzDate(iso, { year: true })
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
  const [loadError, setLoadError] = useState<string | null>(null)

  // Ekrandagi javob joriy so'rovniki bo'lmaguncha — yuklanmoqda
  const url = buildQuery({ page, limit: LIMIT, q: debouncedSearch, status, universityId })
  const [settledUrl, setSettledUrl] = useState<string | null>(null)
  const loading = settledUrl !== url
  const error = loading ? null : loadError
  // A → B → A tez almashsa ham A'ning eski javobi "yuklangan" deb ko'rinmasin
  if (loading && settledUrl !== null) setSettledUrl(null)

  // Filtr va sahifa birga o'zgaradi: alohida effektda qaytarilsa, eski sahifa uchun ortiqcha so'rov ketadi
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search)
      setPage(1)
    }, 400)
    return () => clearTimeout(timer)
  }, [search])

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const fetchData = async () => {
      try {
        const res = await fetchWithNetworkError(url, { credentials: 'include', signal })
        const body = await res.json().catch(() => ({})) as Partial<AdminStudentsResponse> & { error?: string }
        if (signal.aborted) return
        if (!res.ok) throw new Error(body.error || "Talabalarni yuklab bo'lmadi")
        setData(body as AdminStudentsResponse)
        setLoadError(null)
      } catch (err) {
        if (signal.aborted) return
        setLoadError(err instanceof Error ? err.message : 'Xatolik yuz berdi')
        setData(null)
      } finally {
        if (!signal.aborted) setSettledUrl(url)
      }
    }

    void fetchData()
    return () => controller.abort()
  }, [url])

  const stats = data?.stats
  const pagination = data?.pagination

  const statusBreakdown = data?.statusBreakdown
  const pieData = useMemo(() => (statusBreakdown ?? []).map((row, index) => ({
    name: getApplicationWorkflowStageDefinition(row.status).name,
    value: row.count,
    fill: PIE_PALETTE[index % PIE_PALETTE.length],
  })), [statusBreakdown])

  const totalApplications = stats?.total ?? 0

  const clearFilters = () => {
    setSearch('')
    setDebouncedSearch('')
    setStatus('all')
    setUniversityId('all')
    setPage(1)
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
          value={stats?.students}
          hint={stats ? `${totalApplications} ta ariza` : undefined}
          icon={Users}
          tone="neutral"
        />
        <StatCard
          loading={loading && !data}
          title="Qabul qilingan"
          value={stats?.accepted}
          icon={CheckCircle2}
          tone="positive"
        />
        <StatCard
          loading={loading && !data}
          title="Jarayonda"
          value={stats?.processing}
          icon={Hourglass}
          tone="warning"
        />
        <StatCard
          loading={loading && !data}
          title="Rad etilgan / bekor qilingan"
          value={stats?.rejected}
          icon={XOctagon}
          tone="negative"
        />
        <StatCard
          loading={loading && !data}
          title="Viza olingan"
          value={stats?.visaIssued}
          icon={Plane}
          tone="positive"
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-70">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-neutral-500 dark:text-neutral-400" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Talaba qidirish"
            placeholder="Ism, telefon yoki email bo'yicha qidirish"
            className="h-9 pl-9"
          />
        </div>
        <Select value={status} onValueChange={(value) => { setStatus(value); setPage(1) }}>
          <SelectTrigger aria-label="Holat" className="h-9 w-44">
            <SelectValue placeholder="Holat" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Barcha holatlar</SelectItem>
            {APPLICATION_WORKFLOW_STAGE_DEFINITIONS.map((stage) => (
              <SelectItem key={stage.status} value={stage.status}>
                {stage.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={universityId} onValueChange={(value) => { setUniversityId(value); setPage(1) }}>
          <SelectTrigger aria-label="Universitet" className="h-9 w-56">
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

      {!data ? null : <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="h-full overflow-hidden border-border/70 bg-neutral-50/70 dark:bg-neutral-900/60 shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">Davlatlar bo&apos;yicha</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {data?.countryBreakdown.length ? (
              data.countryBreakdown.map((row, index) => {
                const percentage = totalApplications > 0 ? (row.count / totalApplications) * 100 : 0
                return (
                  <div key={row.country} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-1.5 text-neutral-700 dark:text-neutral-200">
                        <span>{resolveCountry(row.country).flag}</span>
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
            title="Arizalar taqsimoti"
            subtitle="Holatlar bo'yicha"
            className="h-full min-h-50"
          />
        </div>
      </div>}

      <Card className="overflow-hidden border-border/70 bg-neutral-50 dark:bg-transparent pt-0">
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
                    {error ? 'Talabalar yuklanmadi.' : "Filtr bo'yicha talabalar topilmadi."}
                  </TableCell>
                </TableRow>
              ) : (
                (data?.students ?? []).map((student) => {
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
                        <span className="mr-1 text-base">{resolveCountry(student.country ?? '').flag}</span>
                        {student.country ?? '—'}
                      </TableCell>
                      <TableCell className="text-sm">{student.universityName}</TableCell>
                      <TableCell className="text-sm text-neutral-700 dark:text-neutral-300">{student.programName}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className={cn('text-xs font-medium', STATUS_STYLES[student.status])}>
                          {getApplicationWorkflowStageDefinition(student.status).name}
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
                  aria-label="Oldingi sahifa"
                  disabled={page <= 1 || loading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="size-4" />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  className="size-8"
                  aria-label="Keyingi sahifa"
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
  hint,
}: {
  title: string
  /** Yuklanmagan bo'lsa "0" emas, chiziqcha ko'rsatiladi */
  value: number | undefined
  hint?: string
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
          <span className="text-2xl font-semibold text-neutral-950 dark:text-neutral-50 tabular-nums">{value ?? '—'}</span>
        )}
        {hint && !loading ? <span className="text-xs text-neutral-500 dark:text-neutral-400">{hint}</span> : null}
      </CardContent>
    </Card>
  )
}
