'use client'

import { useState, useEffect } from 'react'
import useSWR, { mutate } from 'swr'
import {
  BarChart3,
  Plus,
  Trash2,
  Settings,
  Loader2,
  Save,
  Play,
  Download,
  Table,
  PieChart,
  LineChart,
  Filter,
  X,
  Calendar,
  Eye,
  FileText
} from 'lucide-react'

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Checkbox } from '@/components/ui/checkbox'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { api } from '@/lib/client/api'

const fetcher = (url: string) => fetch(url).then(res => res.json())

interface SavedReport {
  id: string
  name: string
  description: string | null
  type: 'TABLE' | 'CHART' | 'PIVOT' | 'SUMMARY'
  config: {
    entity: string
    columns?: string[]
    filters?: Array<{ field: string; operator: string; value: unknown }>
    groupBy?: string[]
    chartType?: string
    dateRange?: { start?: string; end?: string; preset?: string }
  }
  schedule: string | null
  isPublic: boolean
  lastRunAt: string | null
  createdAt: string
}

type ReportFormType = 'TABLE' | 'CHART' | 'PIVOT' | 'SUMMARY'

const ENTITY_OPTIONS = [
  { value: 'deals', label: 'Bitimlar', icon: BarChart3 },
  { value: 'contacts', label: 'Kontaktlar', icon: FileText },
]

const REPORT_TYPES = [
  { value: 'TABLE', label: 'Jadval', icon: Table },
  { value: 'CHART', label: 'Grafik', icon: BarChart3 },
  { value: 'SUMMARY', label: 'Xulosa', icon: PieChart },
]

const OPERATORS = [
  { value: 'equals', label: 'Teng' },
  { value: 'contains', label: 'O\'z ichiga oladi' },
  { value: 'gt', label: 'Katta' },
  { value: 'lt', label: 'Kichik' },
  { value: 'gte', label: 'Katta yoki teng' },
  { value: 'lte', label: 'Kichik yoki teng' },
]

/** Nested object da path orqali qiymat olish (masalan "contact.name") */
function getNestedValue(obj: unknown, path: string): unknown {
  const parts = path.split('.')
  let cur: unknown = obj
  for (const p of parts) {
    cur = cur != null && typeof cur === 'object' && p in (cur as object)
      ? (cur as Record<string, unknown>)[p]
      : undefined
  }
  return cur
}

/** Sana/vaqt qiymatini "2026-01-30 09:42" formatida ko'rsatish */
function formatCellValue(val: unknown): string {
  if (val == null) return '-'
  if (typeof val === 'object' && val !== null && 'name' in (val as object)) {
    return String((val as { name?: string }).name ?? '-')
  }
  if (typeof val === 'object') return JSON.stringify(val)
  const str = String(val)
  const isoMatch = str.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/)
  if (isoMatch) return `${isoMatch[1]} ${isoMatch[2]}`
  const date = new Date(str)
  if (!Number.isNaN(date.getTime())) {
    const y = date.getFullYear()
    const m = String(date.getMonth() + 1).padStart(2, '0')
    const d = String(date.getDate()).padStart(2, '0')
    const h = String(date.getHours()).padStart(2, '0')
    const min = String(date.getMinutes()).padStart(2, '0')
    return `${y}-${m}-${d} ${h}:${min}`
  }
  return str
}

const ENTITY_COLUMNS: Record<string, Array<{ field: string; label: string }>> = {
  deals: [
    { field: 'id', label: 'ID' },
    { field: 'title', label: 'Sarlavha' },
    { field: 'status', label: 'Status' },
    { field: 'valueCents', label: 'Qiymat' },
    { field: 'contact.name', label: 'Kontakt' },
    { field: 'owner.name', label: 'Mas\'ul' },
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
}

export default function ReportBuilder() {
  const { data, isLoading } = useSWR('/api/reports', fetcher)
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [editingReport, setEditingReport] = useState<SavedReport | null>(null)
  const [saving, setSaving] = useState(false)
  const [running, setRunning] = useState(false)
  const [runResult, setRunResult] = useState<{
    data: unknown[]
    report: { config: { entity: string; columns?: string[] } }
  } | null>(null)
  const [showResults, setShowResults] = useState(false)

  const [form, setForm] = useState({
    name: '',
    description: '',
    type: 'TABLE' as ReportFormType,
    entity: 'deals',
    columns: [] as string[],
    isPublic: false,
  })

  const [filters, setFilters] = useState<Array<{ field: string; operator: string; value: string }>>([])

  useEffect(() => {
    if (editingReport) {
      setForm({
        name: editingReport.name,
        description: editingReport.description || '',
        type: editingReport.type as ReportFormType,
        entity: editingReport.config.entity,
        columns: editingReport.config.columns || [],
        isPublic: editingReport.isPublic,
      })
      setFilters(
        (editingReport.config.filters as Array<{ field: string; operator: string; value: string }>) || []
      )
    } else {
      setForm({ name: '', description: '', type: 'TABLE', entity: 'deals', columns: [], isPublic: false })
      setFilters([])
    }
  }, [editingReport])

  const addFilter = () => {
    const cols = ENTITY_COLUMNS[form.entity] || []
    if (cols.length === 0) return
    setFilters([...filters, { field: cols[0].field, operator: 'equals', value: '' }])
  }

  const removeFilter = (index: number) => {
    setFilters(filters.filter((_, i) => i !== index))
  }

  const updateFilter = (index: number, updates: Partial<{ field: string; operator: string; value: string }>) => {
    setFilters(filters.map((f, i) => (i === index ? { ...f, ...updates } : f)))
  }

  const toggleColumn = (field: string) => {
    setForm(prev => ({
      ...prev,
      columns: prev.columns.includes(field)
        ? prev.columns.filter(c => c !== field)
        : [...prev.columns, field],
    }))
  }

  const handleSave = async () => {
    if (!form.name.trim()) {
      toast.error('Hisobot nomi kiritilishi kerak')
      return
    }

    setSaving(true)
    try {
      const config = {
        entity: form.entity,
        columns: form.columns,
        filters: filters.filter(f => f.value),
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
      const result = await api.request<{
        data?: unknown[]
        report?: { config: { entity: string; columns?: string[] } }
      }>(`/api/reports?action=run&id=${id}`, { method: 'POST' })
      if (result?.data && result?.report) {
        setRunResult({ data: result.data, report: result.report })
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
    if (!confirm('Hisobotni o\'chirishni xohlaysizmi?')) return

    await api.request(`/api/reports?id=${id}`, { method: 'DELETE' })
    mutate('/api/reports')
    toast.success('Hisobot o\'chirildi')
  }

  const reports: SavedReport[] = data?.reports || []
  const availableColumns = ENTITY_COLUMNS[form.entity] || []

  return (
    <>
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <BarChart3 className="w-5 h-5" />
              Hisobot Builder
            </CardTitle>
            <CardDescription>
              Maxsus hisobotlar yaratish va tahlil qilish
            </CardDescription>
          </div>
          <Button onClick={() => { setEditingReport(null); setIsDialogOpen(true) }}>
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
                const TypeIcon = REPORT_TYPES.find(t => t.value === report.type)?.icon || Table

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
                          {report.isPublic && <Badge variant="secondary">Ochiq</Badge>}
                        </div>
                        {report.description && (
                          <p className="text-sm text-muted-foreground">{report.description}</p>
                        )}
                        <div className="flex items-center gap-3 mt-1 text-xs text-muted-foreground">
                          <span>{ENTITY_OPTIONS.find(e => e.value === report.config.entity)?.label}</span>
                          <span>•</span>
                          <span>{REPORT_TYPES.find(t => t.value === report.type)?.label}</span>
                          {report.lastRunAt && (
                            <>
                              <span>•</span>
                              <span>Oxirgi ishga tushirish: {new Date(report.lastRunAt).toLocaleDateString('uz')}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleRun(report.id)}
                        disabled={running}
                      >
                        {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                        <span className="ml-1 hidden sm:inline">Ishga tushirish</span>
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => { setEditingReport(report); setIsDialogOpen(true) }}
                      >
                        <Settings className="w-4 h-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleDelete(report.id)}
                      >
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
              <DialogTitle>
                {editingReport ? 'Hisobotni tahrirlash' : 'Yangi hisobot'}
              </DialogTitle>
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
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      placeholder="Oylik arizalar hisoboti"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Hisobot turi</Label>
                    <Select value={form.type} onValueChange={(v) => setForm({ ...form, type: v as ReportFormType })}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {REPORT_TYPES.map(t => (
                          <SelectItem key={t.value} value={t.value}>
                            <div className="flex items-center gap-2">
                              <t.icon className="w-4 h-4" />
                              {t.label}
                            </div>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label>Ma'lumot manbasi</Label>
                  <Select value={form.entity} onValueChange={(v) => setForm({ ...form, entity: v, columns: [] })}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ENTITY_OPTIONS.map(e => (
                        <SelectItem key={e.value} value={e.value}>
                          <div className="flex items-center gap-2">
                            <e.icon className="w-4 h-4" />
                            {e.label}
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
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    placeholder="Bu hisobot nima uchun kerak?"
                    rows={2}
                  />
                </div>

                <div className="flex items-center gap-2">
                  <Switch
                    checked={form.isPublic}
                    onCheckedChange={(v) => setForm({ ...form, isPublic: v })}
                  />
                  <Label>Boshqa xodimlarga ko'rsatish</Label>
                </div>
              </TabsContent>

              <TabsContent value="columns" className="mt-4">
                <div className="space-y-2">
                  <Label>Hisobotda ko'rsatiladigan ustunlar</Label>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-2 p-4 border rounded-lg">
                    {availableColumns.map(col => (
                      <label key={col.field} className="flex items-center gap-2 cursor-pointer">
                        <Checkbox
                          checked={form.columns.includes(col.field)}
                          onCheckedChange={() => toggleColumn(col.field)}
                        />
                        <span className="text-sm">{col.label}</span>
                      </label>
                    ))}
                  </div>
                  {form.columns.length === 0 && (
                    <p className="text-sm text-muted-foreground">Hech bo'lmasa bitta ustun tanlang</p>
                  )}
                </div>
              </TabsContent>

              <TabsContent value="filters" className="mt-4">
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <Label>Filterlar</Label>
                    <Button variant="outline" size="sm" onClick={addFilter}>
                      <Plus className="w-4 h-4 mr-1" />
                      Filter qo'shish
                    </Button>
                  </div>

                  {filters.length === 0 ? (
                    <div className="text-center py-6 text-muted-foreground border rounded-lg">
                      <Filter className="w-8 h-8 mx-auto mb-2 opacity-30" />
                      <p className="text-sm">Filterlar qo'shilmagan</p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {filters.map((filter, index) => (
                        <div key={index} className="flex items-center gap-2 p-2 border rounded-lg">
                          <Select
                            value={filter.field}
                            onValueChange={(v) => updateFilter(index, { field: v })}
                          >
                            <SelectTrigger className="w-[150px]">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {availableColumns.map(col => (
                                <SelectItem key={col.field} value={col.field}>
                                  {col.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>

                          <Select
                            value={filter.operator}
                            onValueChange={(v) => updateFilter(index, { operator: v })}
                          >
                            <SelectTrigger className="w-[130px]">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {OPERATORS.map(op => (
                                <SelectItem key={op.value} value={op.value}>
                                  {op.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>

                          <Input
                            value={filter.value}
                            onChange={(e) => updateFilter(index, { value: e.target.value })}
                            placeholder="Qiymat"
                            className="flex-1"
                          />

                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => removeFilter(index)}
                          >
                            <X className="w-4 h-4" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </TabsContent>
            </Tabs>

            <DialogFooter className="border-t pt-4">
              <Button variant="outline" onClick={() => setIsDialogOpen(false)}>
                Bekor qilish
              </Button>
              <Button onClick={handleSave} disabled={!form.name || saving}>
                {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                <Save className="w-4 h-4 mr-2" />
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
                const columns = config.columns?.length ? config.columns : (ENTITY_COLUMNS[entity]?.map(c => c.field) ?? [])
                const columnLabels = columns.map(field =>
                  ENTITY_COLUMNS[entity]?.find(c => c.field === field)?.label ?? field
                )
                return (
                  <table className="w-full text-sm border-collapse">
                    <thead className="bg-muted sticky top-0">
                      <tr>
                        {columnLabels.map((label, idx) => (
                          <th key={idx} className="text-left p-2 border font-medium">
                            {label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {runResult.data.slice(0, 100).map((row, i) => (
                        <tr key={i} className="border-b hover:bg-muted/50">
                          {columns.map((field, j) => {
                            const val = getNestedValue(row, field)
                            return (
                              <td key={j} className="p-2 border">
                                {formatCellValue(val)}
                              </td>
                            )
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )
              })()
            ) : (
              <div className="text-center py-8 text-muted-foreground">
                {runResult?.data?.length === 0 ? 'Ma\'lumotlar topilmadi' : 'Hisobotni ishga tushiring'}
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
