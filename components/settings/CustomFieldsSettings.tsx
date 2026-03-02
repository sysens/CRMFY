'use client'

import { useEffect, useMemo, useState } from 'react'
import { Loader2, Plus, RefreshCw, Save, Trash } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Checkbox } from "@/components/ui/checkbox"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"

const ENTITY_TYPES = [
  { value: 'contact', label: 'Kontakt' },
  { value: 'deal', label: 'Bitim' },
] as const

const FIELD_TYPES = [
  { value: 'text', label: 'Matn' },
  { value: 'number', label: 'Raqam' },
  { value: 'date', label: 'Sana' },
  { value: 'boolean', label: 'Belgilash (Checkbox)' },
  { value: 'single_select', label: 'Bittalik tanlov' },
  { value: 'multi_select', label: 'Ko\'plik tanlov' },
  { value: 'phone', label: 'Telefon' },
  { value: 'email', label: 'Email' },
  { value: 'file', label: 'Fayl' },
] as const

interface CustomFieldDefinition {
  id: string
  entityType: (typeof ENTITY_TYPES)[number]['value']
  key: string
  label: string
  type: (typeof FIELD_TYPES)[number]['value']
  optionsJson: string[] | null
  required: boolean
  order: number
  createdAt: string
}

type NewFieldState = {
  entityType: (typeof ENTITY_TYPES)[number]['value']
  key: string
  label: string
  type: (typeof FIELD_TYPES)[number]['value']
  required: boolean
  order: number
  options: string
}

type EditState = {
  label: string
  required: boolean
  order: number
  options: string
}

const defaultNewField: NewFieldState = {
  entityType: 'contact',
  key: '',
  label: '',
  type: 'text',
  required: false,
  order: 0,
  options: '',
}

const CustomFieldsSettings = () => {
  const [definitions, setDefinitions] = useState<CustomFieldDefinition[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [filterEntity, setFilterEntity] = useState<'all' | CustomFieldDefinition['entityType']>('all')
  const [newField, setNewField] = useState<NewFieldState>(defaultNewField)
  const [creating, setCreating] = useState(false)

  const [edits, setEdits] = useState<Record<string, EditState>>({})
  const [savingId, setSavingId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const filtered = useMemo(() => {
    if (filterEntity === 'all') return definitions
    return definitions.filter((d) => d.entityType === filterEntity)
  }, [definitions, filterEntity])

  useEffect(() => {
    void loadDefinitions()
  }, [])

    const loadDefinitions = async () => {
      setRefreshing(true)
      setError(null)
      try {
        const query = filterEntity === 'all' ? '' : `?entityType=${filterEntity}`
        const res = await fetch(`/api/custom-fields/definitions${query}`)
        const body = await res.json().catch(() => ({}))
        
        if (!res.ok) {
          throw new Error(body.error || `Error ${res.status}`)
        }
        
        const list = Array.isArray(body.definitions) ? body.definitions : []
        setDefinitions(list)
        
        const nextEdits: Record<string, EditState> = {}
        list.forEach((d: CustomFieldDefinition) => {
          nextEdits[d.id] = {
            label: d.label || '',
            required: !!d.required,
            order: d.order || 0,
            options: Array.isArray(d.optionsJson) ? d.optionsJson.join(', ') : '',
          }
        })
        setEdits(nextEdits)
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Qo\'shimcha maydonlarni yuklashda xatolik'
        setError(message)
      } finally {
        setLoading(false)
        setRefreshing(false)
      }
    }

    const handleCreate = async () => {
      const generatedKey = newField.label
        .trim()
        .toLowerCase()
        .replace(/\s+/g, '_')
        .replace(/[^a-z0-9_]/g, '')

      if (!generatedKey || !newField.label.trim()) return
    if ((newField.type === 'single_select' || newField.type === 'multi_select') && !newField.options.trim()) {
      setError('Tanlov maydonlari uchun variantlar kerak')
      return
    }
      setCreating(true)
      setError(null)
      try {
      const payload: {
        entityType: string
        key: string
        label: string
        type: string
        required: boolean
        order: number
        options?: string[]
      } = {
        entityType: newField.entityType,
        key: generatedKey,
        label: newField.label.trim(),
        type: newField.type,
        required: newField.required,
        order: newField.order,
      }
      if (newField.type === 'single_select' || newField.type === 'multi_select') {
        payload.options = newField.options
          .split(',')
          .map((o) => o.trim())
          .filter(Boolean)
      }
    const res = await fetchWithCsrf('/api/custom-fields/definitions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(body.error || 'Failed to create custom field')
      setNewField(defaultNewField)
      await loadDefinitions()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create custom field')
    } finally {
      setCreating(false)
    }
  }

  const handleUpdate = async (definition: CustomFieldDefinition) => {
    const draft = edits[definition.id]
    if (!draft) return
    const payload: { label?: string; required?: boolean; order?: number; options?: string[] } = {}
    if (draft.label.trim() !== definition.label) payload.label = draft.label.trim()
    if (draft.required !== definition.required) payload.required = draft.required
    if (draft.order !== definition.order) payload.order = draft.order
    if (definition.type === 'single_select' || definition.type === 'multi_select') {
      const parsed = draft.options
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean)
      payload.options = parsed
    }
    if (Object.keys(payload).length === 0) return

    setSavingId(definition.id)
    setError(null)
    try {
      const res = await fetchWithCsrf(`/api/custom-fields/definitions/${definition.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || 'Failed to update field')
      await loadDefinitions()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update field')
    } finally {
      setSavingId(null)
    }
  }

  const handleDelete = async (id: string) => {
    setDeletingId(id)
    setError(null)
    try {
      const res = await fetchWithCsrf(`/api/custom-fields/definitions/${id}`, { method: 'DELETE' })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || 'Failed to delete field')
      await loadDefinitions()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete field')
    } finally {
      setDeletingId(null)
    }
  }

  const renderOptionInput = (definition: CustomFieldDefinition) => {
    if (!(definition.type === 'single_select' || definition.type === 'multi_select')) {
      return <span className="text-muted-foreground text-sm">—</span>
    }
    return (
      <Input
        value={edits[definition.id]?.options ?? ''}
        onChange={(e) =>
          setEdits((prev) => ({
            ...prev,
            [definition.id]: {
              ...(prev[definition.id] ?? { label: definition.label, required: definition.required, order: definition.order, options: '' }),
              options: e.target.value,
            },
          }))
        }
        placeholder="Variant1, Variant2"
      />
    )
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div>
          <CardTitle>Qo'shimcha maydonlar</CardTitle>
          <CardDescription>Kontaktlar va bitimlar uchun qo'shimcha maydonlarni belgilang.</CardDescription>
        </div>
        <div className="flex items-center gap-2">
          <Select value={filterEntity} onValueChange={(v) => setFilterEntity(v as 'all' | CustomFieldDefinition['entityType'])}>
            <SelectTrigger className="h-9 w-[160px] bg-background border-border">
              <SelectValue placeholder="Barcha turlar" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Barcha turlar</SelectItem>
              {ENTITY_TYPES.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="outline" size="sm" onClick={loadDefinitions} disabled={refreshing}>
            {refreshing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            <span className="ml-2">Yangilash</span>
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        {error && <div className="rounded-md border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</div>}

        <div className="rounded-md border border-border">
          <div className="flex items-center justify-between px-4 py-3">
            <div className="space-y-1">
              <h3 className="text-sm font-medium text-foreground">Maydon yaratish</h3>
              <p className="text-xs text-muted-foreground">Kalitlar har bir tur uchun noyob bo'lishi kerak.</p>
            </div>
            <Button onClick={handleCreate} disabled={creating} size="sm">
              {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              <span className="ml-2">Maydon qo'shish</span>
            </Button>
          </div>
          <Separator />
            <div className="grid gap-4 px-4 py-4 md:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1">
                <Label>Tur</Label>
                <Select value={newField.entityType} onValueChange={(v) => setNewField((prev) => ({ ...prev, entityType: v as (typeof ENTITY_TYPES)[number]['value'] }))}>
                  <SelectTrigger className="bg-background border-border h-10">
                    <SelectValue placeholder="Tanlang" />
                  </SelectTrigger>
                  <SelectContent>
                    {ENTITY_TYPES.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Nomi</Label>
                <Input
                  value={newField.label}
                  onChange={(e) => setNewField((prev) => ({ ...prev, label: e.target.value }))}
                  placeholder="Maydon nomi"
                />
              </div>
              <div className="space-y-1">
                <Label>Turi</Label>
                <Select value={newField.type} onValueChange={(v) => setNewField((prev) => ({ ...prev, type: v as (typeof FIELD_TYPES)[number]['value'] }))}>
                  <SelectTrigger className="bg-background border-border h-10">
                    <SelectValue placeholder="Tanlang" />
                  </SelectTrigger>
                  <SelectContent>
                    {FIELD_TYPES.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Tartib</Label>
                <Input
                  type="number"
                  value={newField.order}
                  onChange={(e) => setNewField((prev) => ({ ...prev, order: Number(e.target.value) }))}
                />
              </div>
              {(newField.type === 'single_select' || newField.type === 'multi_select') && (
                <div className="space-y-1 md:col-span-2">
                  <Label>Variantlar (vergul bilan ajratilgan)</Label>
                  <Input
                    value={newField.options}
                    onChange={(e) => setNewField((prev) => ({ ...prev, options: e.target.value }))}
                    placeholder="Variant A, Variant B"
                  />
                </div>
              )}
                <div className="flex items-center gap-2 pt-6">
                  <Checkbox
                    id="new-required"
                    checked={newField.required}
                    onCheckedChange={(checked) => setNewField((prev) => ({ ...prev, required: Boolean(checked) }))}
                  />
                  <Label htmlFor="new-required" className="text-sm font-normal cursor-pointer">
                    Majburiy
                  </Label>
                </div>
              </div>
            </div>
    
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-foreground">Mavjud maydonlar</h3>
                {loading && <span className="text-xs text-muted-foreground">Yuklanmoqda…</span>}
              </div>
              {filtered.length === 0 && !loading ? (
                <div className="rounded-md border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
                  Hozircha qo'shimcha maydonlar yo'q.
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Tur</TableHead>
                      <TableHead>Kalit</TableHead>
                      <TableHead>Nomi</TableHead>
                      <TableHead>Turi</TableHead>
                      <TableHead>Majburiy</TableHead>
                      <TableHead>Tartib</TableHead>
                      <TableHead>Variantlar</TableHead>
                      <TableHead className="text-right">Amallar</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filtered.map((definition) => (
                      <TableRow key={definition.id}>
                        <TableCell className="capitalize">{definition.entityType === 'contact' ? 'Kontakt' : 'Bitim'}</TableCell>
                        <TableCell className="font-mono text-xs">{definition.key}</TableCell>
                        <TableCell>
                          <Input
                            value={edits[definition.id]?.label ?? definition.label}
                            onChange={(e) =>
                              setEdits((prev) => ({
                                ...prev,
                                [definition.id]: {
                                  ...(prev[definition.id] ?? { label: definition.label, required: definition.required, order: definition.order, options: '' }),
                                  label: e.target.value,
                                },
                              }))
                            }
                          />
                        </TableCell>
                        <TableCell className="capitalize text-sm text-foreground">
                          {FIELD_TYPES.find(ft => ft.value === definition.type)?.label || definition.type}
                        </TableCell>
                        <TableCell>
                          <Checkbox
                            checked={edits[definition.id]?.required ?? definition.required}
                            onCheckedChange={(checked) =>
                              setEdits((prev) => ({
                                ...prev,
                                [definition.id]: {
                                  ...(prev[definition.id] ?? { label: definition.label, required: definition.required, order: definition.order, options: '' }),
                                  required: Boolean(checked),
                                },
                              }))
                            }
                          />
                        </TableCell>
                        <TableCell>
                          <Input
                            type="number"
                            value={edits[definition.id]?.order ?? definition.order}
                            onChange={(e) =>
                              setEdits((prev) => ({
                                ...prev,
                                [definition.id]: {
                                  ...(prev[definition.id] ?? { label: definition.label, required: definition.required, order: definition.order, options: '' }),
                                  order: Number(e.target.value),
                                },
                              }))
                            }
                            className="w-24"
                          />
                        </TableCell>
                        <TableCell>{renderOptionInput(definition)}</TableCell>
                        <TableCell className="text-right space-x-2">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleUpdate(definition)}
                            disabled={savingId === definition.id}
                          >
                            {savingId === definition.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                            <span className="ml-2">Saqlash</span>
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-destructive hover:text-destructive/90"
                            onClick={() => handleDelete(definition.id)}
                            disabled={deletingId === definition.id}
                          >
                            {deletingId === definition.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash className="h-4 w-4" />}
                            <span className="ml-2">O'chirish</span>
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </div>
        </CardContent>
      </Card>
  )
}

export default CustomFieldsSettings
