'use client'

import { useEffect, useMemo, useState } from 'react'
import useSWR, { mutate } from 'swr'
import {
  BarChart3,
  Download,
  FileText,
  Filter,
  Loader2,
  PieChart,
  Play,
  Plus,
  RefreshCw,
  Save,
  Settings,
  Table,
  Trash2,
} from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { useConfirmDialog } from '@/components/ui/confirm-dialog'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import {
  Table as DataTable,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { toast } from 'sonner'

import { api } from '@/lib/client/api'
import { useWorkspaceSettings } from '@/lib/client/hooks/use-workspace-settings'

/** Xato javobni "ma'lumot yo'q" deb ko'rsatmaslik uchun !ok holatda xato tashlaydi. */
async function fetcher<T>(url: string): Promise<T> {
  const response = await fetch(url, { credentials: 'include' })
  const body = (await response.json().catch(() => ({}))) as { error?: string } & T
  if (!response.ok) {
    throw new Error(body.error || "Ma'lumotlarni yuklab bo'lmadi")
  }
  return body
}

type ReportEntity = 'applications' | 'deals' | 'contacts'
type ReportFormType = 'TABLE' | 'CHART' | 'PIVOT' | 'SUMMARY'
type ReportFilter =
  | { kind: 'legacy'; field: string; operator: 'equals' | 'contains' | 'gt' | 'lt' | 'gte' | 'lte'; value: string | number | boolean | null }
  | { kind: 'serviceType'; serviceTypeId: string }
  | { kind: 'university'; universityId: string }
  | { kind: 'stage'; stageId: string }

type StoredReportFilter =
  | ReportFilter
  | { field: string; operator: 'equals' | 'contains' | 'gt' | 'lt' | 'gte' | 'lte'; value: string | number | boolean | null }

type ReportCellValue =
  | string
  | number
  | boolean
  | null
  | ReportTableRow
  | ReportCellValue[]

interface ReportTableRow {
  [key: string]: ReportCellValue
}

interface SavedReport {
  id: string
  name: string
  description: string | null
  type: ReportFormType
  config: {
    entity: ReportEntity
    columns?: string[]
    filters?: StoredReportFilter[]
    groupBy?: string[]
    chartType?: string
    dateRange?: { start?: string; end?: string; preset?: string }
  }
  schedule: string | null
  isPublic: boolean
  lastRunAt: string | null
  createdAt: string
}

interface ServiceTypeOption {
  id: string
  key: string
  name: string
}

interface UniversityOption {
  id: string
  name: string
}

interface PipelineStageOption {
  id: string
  name: string
  order: number
  stageType: 'normal' | 'won' | 'lost'
}

interface PipelineOption {
  id: string
  name: string
  stages: PipelineStageOption[]
}

interface ReportMetadataResponse {
  serviceTypes: ServiceTypeOption[]
  universities: UniversityOption[]
  pipelines: PipelineOption[]
}

interface ReportRunResponse {
  data?: ReportTableRow[]
  report?: {
    config: {
      entity: ReportEntity
      columns?: string[]
    }
  }
}

interface FilterFormState {
  serviceTypeId: string
  universityId: string
  stageId: string
}

const ENTITY_OPTIONS: Array<{ value: ReportEntity; label: string; icon: typeof BarChart3 }> = [
  { value: 'deals', label: 'Bitimlar', icon: BarChart3 },
  { value: 'contacts', label: 'Mijozlar', icon: FileText },
]

const REPORT_TYPES: Array<{ value: ReportFormType; label: string; icon: typeof Table }> = [
  { value: 'TABLE', label: 'Jadval', icon: Table },
  { value: 'CHART', label: 'Grafik', icon: BarChart3 },
  { value: 'SUMMARY', label: 'Xulosa', icon: PieChart },
]

const ENTITY_COLUMNS: Record<ReportEntity, Array<{ field: string; label: string }>> = {
  deals: [
    { field: 'id', label: 'ID' },
    { field: 'title', label: 'Sarlavha' },
    { field: 'status', label: 'Status' },
    { field: 'valueCents', label: 'Qiymat' },
    { field: 'contact.name', label: 'Kontakt' },
    { field: 'owner.name', label: "Mas'ul" },
    { field: 'stage.name', label: 'Bosqich' },
    { field: 'createdAt', label: 'Yaratilgan' },
    { field: 'closedAt', label: 'Yopilgan' },
  ],
  contacts: [
    { field: 'id', label: 'ID' },
    { field: 'name', label: 'Ism' },
    { field: 'email', label: 'Email' },
    { field: 'phone', label: 'Telefon' },
    { field: 'createdAt', label: 'Yaratilgan' },
  ],
  applications: [],
}

function getNestedValue(row: ReportTableRow, path: string): ReportCellValue {
  const parts = path.split('.')
  let current: ReportCellValue = row

  for (const part of parts) {
    if (!current || typeof current !== 'object' || Array.isArray(current) || !(part in current)) {
      return null
    }
    current = current[part]
  }

  return current
}

function formatCellValue(value: ReportCellValue): string {
  if (value == null) return '-'

  if (typeof value === 'object' && !Array.isArray(value)) {
    const nameValue = value.name
    if (typeof nameValue === 'string' && nameValue.trim()) {
      return nameValue
    }
    return JSON.stringify(value)
  }

  if (Array.isArray(value)) {
    return value.map((item) => formatCellValue(item)).join(', ')
  }

  const stringValue = String(value)
  const isoMatch = stringValue.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/)
  if (isoMatch) {
    return `${isoMatch[1]} ${isoMatch[2]}`
  }

  const date = new Date(stringValue)
  if (!Number.isNaN(date.getTime()) && stringValue.includes('-')) {
    const year = date.getFullYear()
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')
    const hours = String(date.getHours()).padStart(2, '0')
    const minutes = String(date.getMinutes()).padStart(2, '0')
    return `${year}-${month}-${day} ${hours}:${minutes}`
  }

  return stringValue
}

function normalizeFiltersForForm(filters: SavedReport['config']['filters'] | undefined): FilterFormState {
  const initial: FilterFormState = {
    serviceTypeId: '',
    universityId: '',
    stageId: '',
  }

  if (!filters || filters.length === 0) {
    return initial
  }

  for (const filter of filters) {
    if ('kind' in filter) {
      if (filter.kind === 'serviceType') initial.serviceTypeId = filter.serviceTypeId
      if (filter.kind === 'university') initial.universityId = filter.universityId
      if (filter.kind === 'stage') initial.stageId = filter.stageId
      if (filter.kind === 'legacy') {
        if (filter.field === 'serviceTypeId' && typeof filter.value === 'string') {
          initial.serviceTypeId = filter.value
        }
        if (filter.field === 'universityId' && typeof filter.value === 'string') {
          initial.universityId = filter.value
        }
        if (filter.field === 'stageId' && typeof filter.value === 'string') {
          initial.stageId = filter.value
        }
      }
      continue
    }

    if (filter.field === 'serviceTypeId' && typeof filter.value === 'string') {
      initial.serviceTypeId = filter.value
    }
    if (filter.field === 'universityId' && typeof filter.value === 'string') {
      initial.universityId = filter.value
    }
    if (filter.field === 'stageId' && typeof filter.value === 'string') {
      initial.stageId = filter.value
    }
  }

  return initial
}

function normalizeStoredFilters(filters: SavedReport['config']['filters'] | undefined): ReportFilter[] {
  if (!filters || filters.length === 0) {
    return []
  }

  const normalized: ReportFilter[] = []

  for (const filter of filters) {
    if ('kind' in filter) {
      normalized.push(filter)
      continue
    }

    if (filter.field === 'serviceTypeId' && filter.value && typeof filter.value === 'string') {
      normalized.push({ kind: 'serviceType', serviceTypeId: filter.value })
      continue
    }

    if (filter.field === 'universityId' && filter.value && typeof filter.value === 'string') {
      normalized.push({ kind: 'university', universityId: filter.value })
      continue
    }

    if (filter.field === 'stageId' && filter.value && typeof filter.value === 'string') {
      normalized.push({ kind: 'stage', stageId: filter.value })
      continue
    }

    normalized.push({
      kind: 'legacy',
      field: filter.field,
      operator: filter.operator,
      value: filter.value,
    })
  }

  return normalized
}

function buildFilters(
  entity: ReportEntity,
  filters: FilterFormState,
  selectedServiceTypeKey: string | null,
  existingFilters: SavedReport['config']['filters'] | undefined,
  preserveExistingFilters: boolean
): ReportFilter[] {
  if (entity !== 'deals') {
    return preserveExistingFilters ? normalizeStoredFilters(existingFilters) : []
  }

  const preservedFilters = preserveExistingFilters
    ? normalizeStoredFilters(existingFilters).filter((filter) => {
        if (filter.kind !== 'legacy') {
          return false
        }

        return (
          filter.field !== 'serviceTypeId' &&
          filter.field !== 'universityId' &&
          filter.field !== 'stageId'
        )
      })
    : []

  const result: ReportFilter[] = [...preservedFilters]

  if (filters.serviceTypeId) {
    result.push({ kind: 'serviceType', serviceTypeId: filters.serviceTypeId })
  }

  if (selectedServiceTypeKey === 'university' && filters.universityId) {
    result.push({ kind: 'university', universityId: filters.universityId })
  }

  if (filters.stageId) {
    result.push({ kind: 'stage', stageId: filters.stageId })
  }

  return result
}

export default function ReportBuilder() {
  const { confirmAsync } = useConfirmDialog()
  const { isEnabled: isWorkspaceModuleEnabled } = useWorkspaceSettings()
  const educationEnabled = isWorkspaceModuleEnabled('education')
  const {
    data,
    error: reportsError,
    isLoading,
    isValidating: reportsValidating,
    mutate: refreshReports,
  } = useSWR<{ reports?: SavedReport[] }, Error>('/api/reports', (url: string) =>
    fetcher<{ reports?: SavedReport[] }>(url)
  )
  const {
    data: metadata,
    error: metadataError,
    mutate: refreshMetadata,
  } = useSWR<ReportMetadataResponse, Error>('/api/reports?action=metadata', (url: string) =>
    fetcher<ReportMetadataResponse>(url)
  )

  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [editingReport, setEditingReport] = useState<SavedReport | null>(null)
  const [saving, setSaving] = useState(false)
  const [running, setRunning] = useState(false)
  const [showResults, setShowResults] = useState(false)
  const [runResult, setRunResult] = useState<{
    data: ReportTableRow[]
    report: { config: { entity: ReportEntity; columns?: string[] } }
  } | null>(null)

  const [form, setForm] = useState<{
    name: string
    description: string
    type: ReportFormType
    entity: ReportEntity
    columns: string[]
    isPublic: boolean
  }>({
    name: '',
    description: '',
    type: 'TABLE',
    entity: 'deals',
    columns: [],
    isPublic: false,
  })

  const [filters, setFilters] = useState<FilterFormState>({
    serviceTypeId: '',
    universityId: '',
    stageId: '',
  })

  useEffect(() => {
    if (!editingReport) {
      setForm({
        name: '',
        description: '',
        type: 'TABLE',
        entity: 'deals',
        columns: [],
        isPublic: false,
      })
      setFilters({ serviceTypeId: '', universityId: '', stageId: '' })
      return
    }

    setForm({
      name: editingReport.name,
      description: editingReport.description || '',
      type: editingReport.type,
      entity: editingReport.config.entity,
      columns: editingReport.config.columns || [],
      isPublic: editingReport.isPublic,
    })
    setFilters(normalizeFiltersForForm(editingReport.config.filters))
  }, [editingReport])

  const reports = data?.reports || []
  const availableColumns = ENTITY_COLUMNS[form.entity] || []
  const serviceTypes = useMemo(() => metadata?.serviceTypes || [], [metadata?.serviceTypes])
  const universities = metadata?.universities || []
  const pipelines = useMemo(() => metadata?.pipelines || [], [metadata?.pipelines])

  const selectedServiceType = useMemo(
    () => serviceTypes.find((item) => item.id === filters.serviceTypeId) || null,
    [filters.serviceTypeId, serviceTypes]
  )
  const isUniversityService = selectedServiceType?.key === 'university'
  // Universitet filtri faqat Ta'lim moduli yoqilganda ko'rsatiladi. Saqlangan filtr qiymati o'chirilmaydi.
  const showUniversityFilter = educationEnabled && isUniversityService

  const stageOptions = useMemo(
    () =>
      pipelines.flatMap((pipeline) =>
        pipeline.stages.map((stage) => ({
          ...stage,
          pipelineId: pipeline.id,
          pipelineName: pipeline.name,
        }))
      ),
    [pipelines]
  )
  const selectedStage = useMemo(
    () => stageOptions.find((stage) => stage.id === filters.stageId) || null,
    [filters.stageId, stageOptions]
  )

  useEffect(() => {
    if (form.entity !== 'deals') {
      setFilters({ serviceTypeId: '', universityId: '', stageId: '' })
    }
  }, [form.entity])

  useEffect(() => {
    if (!isUniversityService && filters.universityId) {
      setFilters((current) => ({ ...current, universityId: '' }))
    }
  }, [filters.universityId, isUniversityService])

  const toggleColumn = (field: string) => {
    setForm((current) => ({
      ...current,
      columns: current.columns.includes(field)
        ? current.columns.filter((item) => item !== field)
        : [...current.columns, field],
    }))
  }

  const handleSave = async () => {
    if (!form.name.trim()) {
      toast.error('Hisobot nomi kiritilishi kerak')
      return
    }

    const nextFilters = buildFilters(
      form.entity,
      filters,
      selectedServiceType?.key || null,
      editingReport?.config.filters,
      editingReport?.config.entity === form.entity
    )

    setSaving(true)
    try {
      const config = {
        entity: form.entity,
        columns: form.columns,
        filters: nextFilters,
      }

      if (editingReport) {
        await api.request(`/api/reports?id=${editingReport.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: form.name,
            description: form.description || null,
            config,
            isPublic: form.isPublic,
          }),
        })
        toast.success('Hisobot yangilandi')
      } else {
        await api.request('/api/reports', {
          method: 'POST',
          body: JSON.stringify({
            name: form.name,
            description: form.description || null,
            type: form.type,
            config,
            isPublic: form.isPublic,
          }),
        })
        toast.success('Hisobot yaratildi')
      }

      mutate('/api/reports')
      setIsDialogOpen(false)
      setEditingReport(null)
    } catch {
      toast.error('Xatolik yuz berdi')
    } finally {
      setSaving(false)
    }
  }

  const handleRun = async (id: string) => {
    setRunning(true)
    try {
      const result = await api.request<ReportRunResponse>(`/api/reports?action=run&id=${id}`, {
        method: 'POST',
      })
      if (result.data && result.report) {
        setRunResult({
          data: result.data,
          report: result.report,
        })
        setShowResults(true)
      } else {
        setRunResult(null)
      }
      mutate('/api/reports')
    } catch {
      toast.error('Hisobotni ishga tushirishda xatolik')
    } finally {
      setRunning(false)
    }
  }

  const handleDelete = async (id: string) => {
    const confirmed = await confirmAsync({
      title: "Hisobotni o'chirish",
      message: "Hisobotni o'chirishni xohlaysizmi?",
      confirmLabel: "O'chirish",
      cancelLabel: "Bekor qilish",
      variant: "destructive",
    })
    if (!confirmed) {
      return
    }

    try {
      await api.request(`/api/reports?id=${id}`, { method: 'DELETE' })
      mutate('/api/reports')
      toast.success("Hisobot o'chirildi")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Hisobotni o'chirib bo'lmadi")
    }
  }

  return (
    <>
      <Card className="border-border/80 shadow-sm">
        <CardHeader className="flex flex-col gap-4 border-b border-border/60 pb-6 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-4">
            <div>
              <CardTitle className="flex items-center gap-2 text-xl">
                <BarChart3 className="h-5 w-5 text-orange-500" />
                Hisobot Builder
              </CardTitle>
              <CardDescription className="mt-1 max-w-2xl">
                Maxsus hisobotlar yarating, ularni qayta ishlating va tanlangan
                segmentlar bo&apos;yicha tezda natija oling.
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              <Badge variant="secondary" className="rounded-full px-3 py-1">
                {reports.length} ta hisobot
              </Badge>
              <Badge variant="outline" className="rounded-full px-3 py-1">
                {reports.filter((report) => report.isPublic).length} ta ochiq
              </Badge>
              <Badge variant="outline" className="rounded-full px-3 py-1">
                {reports.filter((report) => report.lastRunAt).length} ta ishga tushirilgan
              </Badge>
            </div>
          </div>
          <Button
            className="rounded-2xl"
            onClick={() => {
              setEditingReport(null)
              setIsDialogOpen(true)
            }}
          >
            <Plus className="w-4 h-4 mr-2" />
            Yangi hisobot
          </Button>
        </CardHeader>
        <CardContent className="pt-6">
          {isLoading ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="w-6 h-6 animate-spin" />
            </div>
          ) : reportsError && !data ? (
            <div className="rounded-3xl border border-destructive/20 bg-destructive/5 px-6 py-12 text-center">
              <p className="text-base font-medium text-neutral-950 dark:text-neutral-50">Hisobotlarni yuklab bo&apos;lmadi</p>
              <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">{reportsError.message}</p>
              <Button
                variant="outline"
                size="sm"
                className="mt-4 rounded-2xl"
                onClick={() => void refreshReports()}
                disabled={reportsValidating}
              >
                {reportsValidating ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="mr-2 h-4 w-4" />
                )}
                Qayta urinish
              </Button>
            </div>
          ) : reports.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-border/80 bg-neutral-200/20 dark:bg-neutral-800/20 px-6 py-16 text-center text-neutral-500 dark:text-neutral-400">
              <BarChart3 className="mx-auto mb-4 h-12 w-12 opacity-20" />
              <p className="text-base font-medium text-neutral-950 dark:text-neutral-50">Hisobotlar topilmadi</p>
              <p className="mt-1 text-sm">
                Yangi hisobot yaratib, ma&apos;lumotlarni tahlil qilishni boshlang.
              </p>
            </div>
          ) : (
            <div className="grid gap-4 xl:grid-cols-2">
              {reports.map((report) => {
                const TypeIcon = REPORT_TYPES.find((item) => item.value === report.type)?.icon || Table
                return (
                  <div
                    key={report.id}
                    className="rounded-3xl border border-border/80 bg-neutral-50/70 dark:bg-neutral-900/60 p-5 shadow-sm transition-colors hover:bg-neutral-200 dark:bg-neutral-800/25"
                  >
                    <div className="flex flex-col gap-4">
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex items-start gap-4">
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-orange-500/10 text-orange-500">
                            <TypeIcon className="h-5 w-5" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="truncate text-base font-semibold text-neutral-950 dark:text-neutral-50">{report.name}</p>
                              {report.isPublic ? (
                                <Badge variant="secondary" className="rounded-full px-2.5 py-0.5">
                                  Ochiq
                                </Badge>
                              ) : null}
                            </div>
                            <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
                              {report.description || 'Tavsif qo‘shilmagan'}
                            </p>
                          </div>
                        </div>
                        <Badge variant="outline" className="rounded-full px-2.5 py-1 text-[11px]">
                          {REPORT_TYPES.find((item) => item.value === report.type)?.label}
                        </Badge>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-neutral-500 dark:text-neutral-400">
                        <Badge variant="outline" className="rounded-full px-2.5 py-1">
                          {ENTITY_OPTIONS.find((item) => item.value === report.config.entity)?.label}
                        </Badge>
                        <span>{report.config.columns?.length || 0} ta ustun</span>
                        <span>{new Date(report.createdAt).toLocaleDateString('uz-UZ')}</span>
                        <span>
                          {report.lastRunAt
                            ? `Oxirgi ishga tushirish: ${new Date(report.lastRunAt).toLocaleDateString('uz-UZ')}`
                            : 'Hali ishga tushirilmagan'}
                        </span>
                      </div>
                      <Separator />
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          className="rounded-2xl"
                          onClick={() => void handleRun(report.id)}
                          disabled={running}
                        >
                          {running ? (
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          ) : (
                            <Play className="mr-2 h-4 w-4" />
                          )}
                          Ishga tushirish
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="rounded-2xl"
                          onClick={() => {
                            setEditingReport(report)
                            setIsDialogOpen(true)
                          }}
                        >
                          <Settings className="mr-2 h-4 w-4" />
                          Tahrirlash
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="rounded-2xl text-destructive hover:text-destructive"
                          onClick={() => void handleDelete(report.id)}
                        >
                          <Trash2 className="mr-2 h-4 w-4" />
                          O‘chirish
                        </Button>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>

        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogContent className="flex max-h-[90vh] max-w-4xl flex-col overflow-hidden rounded-[2rem] border-border/80 p-0 shadow-xl">
            <DialogHeader className="border-b border-border/70 px-6 py-5">
              <DialogTitle>{editingReport ? 'Hisobotni tahrirlash' : 'Yangi hisobot'}</DialogTitle>
              <DialogDescription>
                Hisobot konfiguratsiyasini bosqichma-bosqich sozlang: asosiy ma&apos;lumotlar,
                ustunlar va filterlar.
              </DialogDescription>
            </DialogHeader>

            <Tabs defaultValue="general" className="flex flex-1 flex-col overflow-hidden px-6 py-5">
              <TabsList className="grid w-full grid-cols-3 rounded-2xl bg-neutral-200/60 dark:bg-neutral-800/60 p-1">
                <TabsTrigger value="general">Asosiy</TabsTrigger>
                <TabsTrigger value="columns">Ustunlar</TabsTrigger>
                <TabsTrigger value="filters">Filterlar</TabsTrigger>
              </TabsList>

              <ScrollArea className="mt-5 flex-1 pr-1">
              <TabsContent value="general" className="mt-0 space-y-4">
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label>Hisobot nomi *</Label>
                    <Input
                      value={form.name}
                      onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                      placeholder="Oylik bitimlar hisoboti"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Hisobot turi</Label>
                    <Select
                      value={form.type}
                      onValueChange={(value: ReportFormType) =>
                        setForm((current) => ({ ...current, type: value }))
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {REPORT_TYPES.map((reportType) => (
                          <SelectItem key={reportType.value} value={reportType.value}>
                            <div className="flex items-center gap-2">
                              <reportType.icon className="w-4 h-4" />
                              {reportType.label}
                            </div>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label>Ma'lumot manbasi</Label>
                  <Select
                    value={form.entity}
                    onValueChange={(value: ReportEntity) =>
                      setForm((current) => ({ ...current, entity: value, columns: [] }))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ENTITY_OPTIONS.map((entity) => (
                        <SelectItem key={entity.value} value={entity.value}>
                          <div className="flex items-center gap-2">
                            <entity.icon className="w-4 h-4" />
                            {entity.label}
                          </div>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label>Tavsif</Label>
                  <Textarea
                    value={form.description}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, description: event.target.value }))
                    }
                    placeholder="Bu hisobot nima uchun kerak?"
                    rows={2}
                  />
                </div>

                <div className="flex items-center gap-2">
                  <Switch
                    checked={form.isPublic}
                    onCheckedChange={(value) => setForm((current) => ({ ...current, isPublic: value }))}
                  />
                  <Label>Boshqa xodimlarga ko'rsatish</Label>
                </div>
              </TabsContent>

              <TabsContent value="columns" className="mt-0">
                <div className="space-y-2">
                  <Label>Hisobotda ko'rsatiladigan ustunlar</Label>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-2 p-4 border rounded-lg">
                    {availableColumns.map((column) => (
                      <label key={column.field} className="flex items-center gap-2 cursor-pointer">
                        <Checkbox
                          checked={form.columns.includes(column.field)}
                          onCheckedChange={() => toggleColumn(column.field)}
                        />
                        <span className="text-sm">{column.label}</span>
                      </label>
                    ))}
                  </div>
                  {form.columns.length === 0 ? (
                    <p className="text-sm text-neutral-500 dark:text-neutral-400">Hech bo'lmasa bitta ustun tanlang</p>
                  ) : null}
                </div>
              </TabsContent>

              <TabsContent value="filters" className="mt-0">
                {form.entity !== 'deals' ? (
                  <div className="rounded-lg border p-4 text-sm text-neutral-500 dark:text-neutral-400">
                    Soddalashtirilgan filterlar hozircha bitim hisobotlari uchun yoqilgan.
                  </div>
                ) : (
                  <div className="space-y-5">
                    <div className="rounded-lg border p-4 space-y-4">
                      <div className="flex items-center gap-2">
                        <Filter className="w-4 h-4 text-orange-500" />
                        <div>
                          <p className="text-sm font-medium">Bitimlarni aniq segment bo'yicha oling</p>
                          <p className="text-xs text-neutral-500 dark:text-neutral-400">
                            {educationEnabled
                              ? "Avval xizmat turini tanlang, kerak bo'lsa universitet va bosqichni ham cheklang."
                              : "Avval xizmat turini tanlang, kerak bo'lsa bosqichni ham cheklang."}
                          </p>
                        </div>
                      </div>

                      {metadataError && !metadata ? (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2">
                          <p className="text-sm text-destructive">
                            Filter ma&apos;lumotlarini yuklab bo&apos;lmadi: {metadataError.message}
                          </p>
                          <Button variant="outline" size="sm" onClick={() => void refreshMetadata()}>
                            <RefreshCw className="mr-2 h-4 w-4" />
                            Qayta urinish
                          </Button>
                        </div>
                      ) : null}

                      <div className="grid gap-4 md:grid-cols-2">
                        <div className="space-y-2">
                          <Label>Xizmat turi</Label>
                          <Select
                            value={filters.serviceTypeId || 'all'}
                            onValueChange={(value) =>
                              setFilters((current) => ({
                                ...current,
                                serviceTypeId: value === 'all' ? '' : value,
                                universityId: value === 'all' ? '' : current.universityId,
                              }))
                            }
                          >
                            <SelectTrigger>
                              <SelectValue placeholder="Barcha xizmat turlari" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="all">Barcha xizmat turlari</SelectItem>
                              {serviceTypes.map((serviceType) => (
                                <SelectItem key={serviceType.id} value={serviceType.id}>
                                  {serviceType.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>

                        <div className="space-y-2">
                          <Label>Bosqich</Label>
                          <Select
                            value={filters.stageId || 'all'}
                            onValueChange={(value) =>
                              setFilters((current) => ({
                                ...current,
                                stageId: value === 'all' ? '' : value,
                              }))
                            }
                          >
                            <SelectTrigger>
                              <SelectValue placeholder="Barcha bosqichlar" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="all">Barcha bosqichlar</SelectItem>
                              {stageOptions.map((stage) => (
                                <SelectItem key={stage.id} value={stage.id}>
                                  {stage.pipelineName} / {stage.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>

                      {showUniversityFilter ? (
                        <div className="space-y-2">
                          <Label>Universitet</Label>
                          <Select
                            value={filters.universityId || 'all'}
                            onValueChange={(value) =>
                              setFilters((current) => ({
                                ...current,
                                universityId: value === 'all' ? '' : value,
                              }))
                            }
                          >
                            <SelectTrigger>
                              <SelectValue placeholder="Barcha universitetlar" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="all">Barcha universitetlar</SelectItem>
                              {universities.map((university) => (
                                <SelectItem key={university.id} value={university.id}>
                                  {university.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      ) : null}

                      <div className={educationEnabled ? 'grid gap-3 md:grid-cols-3' : 'grid gap-3 md:grid-cols-2'}>
                        <div className="rounded-2xl border border-border/80 bg-neutral-200/20 dark:bg-neutral-800/20 p-4">
                          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-neutral-500 dark:text-neutral-400">
                            Xizmat turi
                          </p>
                          <p className="mt-2 text-sm font-medium">
                            {selectedServiceType?.name || 'Barchasi'}
                          </p>
                        </div>
                        {educationEnabled ? (
                          <div className="rounded-2xl border border-border/80 bg-neutral-200/20 dark:bg-neutral-800/20 p-4">
                            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-neutral-500 dark:text-neutral-400">
                              Universitet
                            </p>
                            <p className="mt-2 text-sm font-medium">
                              {universities.find((item) => item.id === filters.universityId)?.name || 'Barchasi'}
                            </p>
                          </div>
                        ) : null}
                        <div className="rounded-2xl border border-border/80 bg-neutral-200/20 dark:bg-neutral-800/20 p-4">
                          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-neutral-500 dark:text-neutral-400">
                            Bosqich
                          </p>
                          <p className="mt-2 text-sm font-medium">
                            {selectedStage ? `${selectedStage.pipelineName} / ${selectedStage.name}` : 'Barchasi'}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </TabsContent>
              </ScrollArea>
            </Tabs>

            <DialogFooter className="border-t border-border/70 px-6 py-4">
              <Button variant="outline" onClick={() => setIsDialogOpen(false)}>
                Bekor qilish
              </Button>
              <Button onClick={() => void handleSave()} disabled={!form.name || saving}>
                {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Save className="w-4 h-4 mr-2" />}
                Saqlash
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </Card>

      <Dialog open={showResults} onOpenChange={setShowResults}>
        <DialogContent className="flex max-h-[84vh] max-w-5xl flex-col overflow-hidden rounded-[2rem] border-border/80 p-0 shadow-xl">
          <DialogHeader className="border-b border-border/70 px-6 py-5">
            <DialogTitle>Hisobot natijalari</DialogTitle>
            <DialogDescription>
              Ishga tushirilgan hisobot natijasi. Jadvalda faqat birinchi 100 ta qator ko‘rsatiladi.
            </DialogDescription>
          </DialogHeader>
          <div className="flex-1 overflow-hidden px-6 py-5">
            {runResult && runResult.data.length > 0 ? (
              (() => {
                const config = runResult.report.config
                const entity = config.entity || 'deals'
                const columns =
                  config.columns && config.columns.length > 0
                    ? config.columns
                    : (ENTITY_COLUMNS[entity] || []).map((column) => column.field)
                const columnLabels = columns.map(
                  (field) => ENTITY_COLUMNS[entity].find((column) => column.field === field)?.label || field
                )

                return (
                  <Card className="flex h-full flex-col border-border/80 shadow-sm">
                    <CardHeader className="border-b border-border/70 pb-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <CardTitle className="text-base">Natijalar jadvali</CardTitle>
                          <CardDescription>
                            {runResult.data.length} ta yozuv topildi, birinchi 100 tasi ko‘rsatilmoqda.
                          </CardDescription>
                        </div>
                        <Badge variant="outline" className="rounded-full px-3 py-1">
                          {columnLabels.length} ta ustun
                        </Badge>
                      </div>
                    </CardHeader>
                    <CardContent className="min-h-0 flex-1 p-0">
                      <ScrollArea className="h-[52vh]">
                        <DataTable>
                          <TableHeader className="sticky top-0 z-10 bg-neutral-200/60 dark:bg-neutral-800/60 backdrop-blur">
                            <TableRow>
                              {columnLabels.map((label) => (
                                <TableHead key={label} className="whitespace-nowrap px-4 py-3 font-semibold">
                                  {label}
                                </TableHead>
                              ))}
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {runResult.data.slice(0, 100).map((row, rowIndex) => (
                              <TableRow key={`${rowIndex}-${columns.join(':')}`}>
                                {columns.map((field) => (
                                  <TableCell key={`${rowIndex}-${field}`} className="px-4 py-3 align-top">
                                    {formatCellValue(getNestedValue(row, field))}
                                  </TableCell>
                                ))}
                              </TableRow>
                            ))}
                          </TableBody>
                        </DataTable>
                      </ScrollArea>
                    </CardContent>
                  </Card>
                )
              })()
            ) : (
              <div className="flex h-full items-center justify-center rounded-3xl border border-dashed border-border/80 bg-neutral-200/20 dark:bg-neutral-800/20 py-12 text-center text-neutral-500 dark:text-neutral-400">
                {runResult?.data.length === 0 ? "Ma'lumotlar topilmadi" : 'Hisobotni ishga tushiring'}
              </div>
            )}
          </div>
          <DialogFooter className="border-t border-border/70 px-6 py-4">
            <Button variant="outline" onClick={() => setShowResults(false)}>
              Yopish
            </Button>
            <Button>
              <Download className="w-4 h-4 mr-2" />
              Export
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
