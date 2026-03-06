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
  Save,
  Settings,
  Table,
  Trash2,
} from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { toast } from 'sonner'

import { api } from '@/lib/client/api'

const fetcher = (url: string) => fetch(url, { credentials: 'include' }).then((res) => res.json())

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
  { value: 'contacts', label: 'Kontaktlar', icon: FileText },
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
  const { data, isLoading } = useSWR<{ reports?: SavedReport[] }>('/api/reports', fetcher)
  const { data: metadata } = useSWR<ReportMetadataResponse>('/api/reports?action=metadata', fetcher)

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
  const serviceTypes = metadata?.serviceTypes || []
  const universities = metadata?.universities || []
  const pipelines = metadata?.pipelines || []

  const selectedServiceType = useMemo(
    () => serviceTypes.find((item) => item.id === filters.serviceTypeId) || null,
    [filters.serviceTypeId, serviceTypes]
  )
  const isUniversityService = selectedServiceType?.key === 'university'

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
    if (!confirm("Hisobotni o'chirishni xohlaysizmi?")) {
      return
    }

    await api.request(`/api/reports?id=${id}`, { method: 'DELETE' })
    mutate('/api/reports')
    toast.success("Hisobot o'chirildi")
  }

  return (
    <>
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <BarChart3 className="w-5 h-5" />
              Hisobot Builder
            </CardTitle>
            <CardDescription>Maxsus hisobotlar yaratish va tahlil qilish</CardDescription>
          </div>
          <Button
            onClick={() => {
              setEditingReport(null)
              setIsDialogOpen(true)
            }}
          >
            <Plus className="w-4 h-4 mr-2" />
            Yangi hisobot
          </Button>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="w-6 h-6 animate-spin" />
            </div>
          ) : reports.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <BarChart3 className="w-12 h-12 mx-auto mb-4 opacity-20" />
              <p>Hisobotlar topilmadi</p>
              <p className="text-sm">Yangi hisobot yaratib, ma'lumotlarni tahlil qilishni boshlang</p>
            </div>
          ) : (
            <div className="grid gap-3">
              {reports.map((report) => {
                const TypeIcon = REPORT_TYPES.find((item) => item.value === report.type)?.icon || Table
                return (
                  <div
                    key={report.id}
                    className="flex items-center justify-between p-4 border rounded-lg hover:bg-muted/50"
                  >
                    <div className="flex items-center gap-4">
                      <div className="w-10 h-10 rounded-full bg-blue-100 dark:bg-blue-900 flex items-center justify-center">
                        <TypeIcon className="w-5 h-5 text-blue-600" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <p className="font-medium">{report.name}</p>
                          {report.isPublic ? <Badge variant="secondary">Ochiq</Badge> : null}
                        </div>
                        {report.description ? (
                          <p className="text-sm text-muted-foreground">{report.description}</p>
                        ) : null}
                        <div className="flex items-center gap-3 mt-1 text-xs text-muted-foreground">
                          <span>{ENTITY_OPTIONS.find((item) => item.value === report.config.entity)?.label}</span>
                          <span>•</span>
                          <span>{REPORT_TYPES.find((item) => item.value === report.type)?.label}</span>
                          {report.lastRunAt ? (
                            <>
                              <span>•</span>
                              <span>
                                Oxirgi ishga tushirish: {new Date(report.lastRunAt).toLocaleDateString('uz')}
                              </span>
                            </>
                          ) : null}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void handleRun(report.id)}
                        disabled={running}
                      >
                        {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                        <span className="ml-1 hidden sm:inline">Ishga tushirish</span>
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => {
                          setEditingReport(report)
                          setIsDialogOpen(true)
                        }}
                      >
                        <Settings className="w-4 h-4" />
                      </Button>
                      <Button variant="ghost" size="icon" onClick={() => void handleDelete(report.id)}>
                        <Trash2 className="w-4 h-4 text-destructive" />
                      </Button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>

        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogContent className="max-w-3xl max-h-[90vh] overflow-hidden flex flex-col">
            <DialogHeader>
              <DialogTitle>{editingReport ? 'Hisobotni tahrirlash' : 'Yangi hisobot'}</DialogTitle>
            </DialogHeader>

            <Tabs defaultValue="general" className="flex-1 overflow-y-auto">
              <TabsList className="grid w-full grid-cols-3">
                <TabsTrigger value="general">Asosiy</TabsTrigger>
                <TabsTrigger value="columns">Ustunlar</TabsTrigger>
                <TabsTrigger value="filters">Filterlar</TabsTrigger>
              </TabsList>

              <TabsContent value="general" className="space-y-4 mt-4">
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label>Hisobot nomi *</Label>
                    <Input
                      value={form.name}
                      onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                      placeholder="Oylik arizalar hisoboti"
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

              <TabsContent value="columns" className="mt-4">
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
                    <p className="text-sm text-muted-foreground">Hech bo'lmasa bitta ustun tanlang</p>
                  ) : null}
                </div>
              </TabsContent>

              <TabsContent value="filters" className="mt-4">
                {form.entity !== 'deals' ? (
                  <div className="rounded-lg border p-4 text-sm text-muted-foreground">
                    Soddalashtirilgan filterlar hozircha bitim hisobotlari uchun yoqilgan.
                  </div>
                ) : (
                  <div className="space-y-5">
                    <div className="rounded-lg border p-4 space-y-4">
                      <div className="flex items-center gap-2">
                        <Filter className="w-4 h-4 text-primary" />
                        <div>
                          <p className="text-sm font-medium">Bitimlarni aniq segment bo'yicha oling</p>
                          <p className="text-xs text-muted-foreground">
                            Avval xizmat turini tanlang, kerak bo'lsa universitet va bosqichni ham cheklang.
                          </p>
                        </div>
                      </div>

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

                      {isUniversityService ? (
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
                    </div>
                  </div>
                )}
              </TabsContent>
            </Tabs>

            <DialogFooter className="border-t pt-4">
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
        <DialogContent className="max-w-4xl max-h-[80vh] overflow-hidden flex flex-col">
          <DialogHeader>
            <DialogTitle>Hisobot natijalari</DialogTitle>
          </DialogHeader>
          <div className="flex-1 overflow-auto">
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
                  <table className="w-full text-sm border-collapse">
                    <thead className="bg-muted sticky top-0">
                      <tr>
                        {columnLabels.map((label) => (
                          <th key={label} className="text-left p-2 border font-medium">
                            {label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {runResult.data.slice(0, 100).map((row, rowIndex) => (
                        <tr key={`${rowIndex}-${columns.join(':')}`} className="border-b hover:bg-muted/50">
                          {columns.map((field) => (
                            <td key={`${rowIndex}-${field}`} className="p-2 border">
                              {formatCellValue(getNestedValue(row, field))}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )
              })()
            ) : (
              <div className="text-center py-8 text-muted-foreground">
                {runResult?.data.length === 0 ? "Ma'lumotlar topilmadi" : 'Hisobotni ishga tushiring'}
              </div>
            )}
          </div>
          <DialogFooter>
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
