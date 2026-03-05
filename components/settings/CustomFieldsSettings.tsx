'use client'

import { useEffect, useMemo, useState } from 'react'
import { Loader2, Plus, RefreshCw, Save, Trash } from 'lucide-react'

import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

const ENTITY_TYPES = [
  { value: 'contact', label: 'Kontakt' },
  { value: 'deal', label: 'Bitim' },
  { value: 'lead', label: 'Lid' },
  { value: 'university', label: 'Universitet' },
] as const

const FIELD_TYPES = [
  { value: 'text', label: 'Matn' },
  { value: 'number', label: 'Raqam' },
  { value: 'date', label: 'Sana' },
  { value: 'boolean', label: 'Checkbox' },
  { value: 'single_select', label: 'Bitta tanlov' },
  { value: 'multi_select', label: "Ko'p tanlov" },
  { value: 'phone', label: 'Telefon' },
  { value: 'email', label: 'Email' },
  { value: 'file', label: 'Fayl' },
] as const

type EntityType = (typeof ENTITY_TYPES)[number]['value']
type FieldType = (typeof FIELD_TYPES)[number]['value']

interface ServiceType {
  id: string
  key: string
  name: string
  isSystem: boolean
}

interface CustomFieldDefinition {
  id: string
  entityType: EntityType
  key: string
  label: string
  type: FieldType
  optionsJson: string[] | null
  required: boolean
  order: number
  createdAt: string
  serviceType: ServiceType
}

interface CustomFieldsSettingsProps {
  canEdit?: boolean
}

type NewFieldState = {
  serviceTypeId: string
  entityType: EntityType
  label: string
  type: FieldType
  required: boolean
  order: number
  options: string
}

type EditState = {
  label: string
  required: boolean
  order: number
  options: string
  serviceTypeId: string
}

const defaultNewField = (serviceTypeId = ''): NewFieldState => ({
  serviceTypeId,
  entityType: 'contact',
  label: '',
  type: 'text',
  required: false,
  order: 0,
  options: '',
})

function generateKey(label: string) {
  return label
    .trim()
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s-]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

function parseOptions(value: string) {
  return Array.from(
    new Set(
      value
        .split(',')
        .map((option) => option.trim())
        .filter(Boolean)
    )
  )
}

const CustomFieldsSettings = ({ canEdit = false }: CustomFieldsSettingsProps) => {
  const [definitions, setDefinitions] = useState<CustomFieldDefinition[]>([])
  const [serviceTypes, setServiceTypes] = useState<ServiceType[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [filterEntity, setFilterEntity] = useState<'all' | EntityType>('all')
  const [filterServiceTypeId, setFilterServiceTypeId] = useState<'all' | string>('all')
  const [newField, setNewField] = useState<NewFieldState>(defaultNewField())
  const [newServiceTypeName, setNewServiceTypeName] = useState('')
  const [creatingField, setCreatingField] = useState(false)
  const [creatingServiceType, setCreatingServiceType] = useState(false)
  const [edits, setEdits] = useState<Record<string, EditState>>({})
  const [savingId, setSavingId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const universityServiceTypeId = useMemo(
    () => serviceTypes.find((serviceType) => serviceType.key === 'university')?.id ?? '',
    [serviceTypes]
  )

  const getAllowedServiceTypes = (entityType: EntityType) => {
    if (entityType === 'university') {
      return serviceTypes.filter((serviceType) => serviceType.key === 'university')
    }
    return serviceTypes
  }

  const filteredDefinitions = useMemo(() => {
    return definitions.filter((definition) => {
      const matchesEntity = filterEntity === 'all' || definition.entityType === filterEntity
      const matchesServiceType =
        filterServiceTypeId === 'all' || definition.serviceType.id === filterServiceTypeId
      return matchesEntity && matchesServiceType
    })
  }, [definitions, filterEntity, filterServiceTypeId])

  const loadData = async () => {
    setRefreshing(true)
    setError(null)

    try {
      const [definitionsRes, serviceTypesRes] = await Promise.all([
        fetch('/api/custom-fields/definitions?allServiceTypes=true', { credentials: 'include' }),
        fetch('/api/service-types', { credentials: 'include' }),
      ])

      const [definitionsBody, serviceTypesBody] = await Promise.all([
        definitionsRes.json().catch(() => ({})),
        serviceTypesRes.json().catch(() => ({})),
      ])

      if (!definitionsRes.ok) {
        throw new Error(definitionsBody.error || `Error ${definitionsRes.status}`)
      }
      if (!serviceTypesRes.ok) {
        throw new Error(serviceTypesBody.error || `Error ${serviceTypesRes.status}`)
      }

      const nextDefinitions = Array.isArray(definitionsBody.definitions)
        ? definitionsBody.definitions
        : []
      const nextServiceTypes = Array.isArray(serviceTypesBody.serviceTypes)
        ? serviceTypesBody.serviceTypes
        : []

      setDefinitions(nextDefinitions)
      setServiceTypes(nextServiceTypes)

      setEdits(
        Object.fromEntries(
          nextDefinitions.map((definition: CustomFieldDefinition) => [
            definition.id,
            {
              label: definition.label,
              required: definition.required,
              order: definition.order,
              options: Array.isArray(definition.optionsJson)
                ? definition.optionsJson.join(', ')
                : '',
              serviceTypeId: definition.serviceType.id,
            },
          ])
        )
      )

      setNewField((current) => {
        const fallbackServiceTypeId = nextServiceTypes[0]?.id ?? ''
        return current.serviceTypeId
          ? current
          : {
              ...current,
              serviceTypeId: fallbackServiceTypeId,
            }
      })
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Qo'shimcha maydonlarni yuklashda xatolik"
      )
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }

  useEffect(() => {
    void loadData()
  }, [])

  const handleCreateServiceType = async () => {
    const trimmedName = newServiceTypeName.trim()
    if (!trimmedName) {
      return
    }

    setCreatingServiceType(true)
    setError(null)

    try {
      const response = await fetchWithCsrf('/api/service-types', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmedName }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) {
        throw new Error(body.error || "Xizmat yo'nalishini yaratib bo'lmadi")
      }

      setNewServiceTypeName('')
      await loadData()
      if (body.serviceType?.id) {
        setNewField((current) => ({ ...current, serviceTypeId: body.serviceType.id }))
        setFilterServiceTypeId(body.serviceType.id)
      }
    } catch (createError) {
      setError(
        createError instanceof Error
          ? createError.message
          : "Xizmat yo'nalishini yaratib bo'lmadi"
      )
    } finally {
      setCreatingServiceType(false)
    }
  }

  const handleCreateField = async () => {
    const key = generateKey(newField.label)
    if (!key || !newField.label.trim() || !newField.serviceTypeId) {
      setError("Xizmat yo'nalishi va maydon nomini kiriting")
      return
    }

    const options = parseOptions(newField.options)
    if (
      (newField.type === 'single_select' || newField.type === 'multi_select') &&
      options.length === 0
    ) {
      setError('Tanlov maydonlari uchun variantlar kerak')
      return
    }

    setCreatingField(true)
    setError(null)
    try {
      const response = await fetchWithCsrf('/api/custom-fields/definitions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entityType: newField.entityType,
          serviceTypeId: newField.serviceTypeId,
          key,
          label: newField.label.trim(),
          type: newField.type,
          required: newField.required,
          order: newField.order,
          options:
            newField.type === 'single_select' || newField.type === 'multi_select'
              ? options
              : undefined,
        }),
      })

      const body = await response.json().catch(() => ({}))
      if (!response.ok) {
        throw new Error(body.error || "Maydonni yaratib bo'lmadi")
      }

      setNewField(defaultNewField(newField.serviceTypeId))
      await loadData()
    } catch (createError) {
      setError(
        createError instanceof Error ? createError.message : "Maydonni yaratib bo'lmadi"
      )
    } finally {
      setCreatingField(false)
    }
  }

  const handleUpdateField = async (definition: CustomFieldDefinition) => {
    const draft = edits[definition.id]
    if (!draft) return

    const payload: Record<string, unknown> = {}
    if (draft.label.trim() !== definition.label) payload.label = draft.label.trim()
    if (draft.required !== definition.required) payload.required = draft.required
    if (draft.order !== definition.order) payload.order = draft.order
    if (draft.serviceTypeId !== definition.serviceType.id) payload.serviceTypeId = draft.serviceTypeId

    if (definition.type === 'single_select' || definition.type === 'multi_select') {
      payload.options = parseOptions(draft.options)
    }

    if (Object.keys(payload).length === 0) {
      return
    }

    setSavingId(definition.id)
    setError(null)
    try {
      const response = await fetchWithCsrf(`/api/custom-fields/definitions/${definition.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) {
        throw new Error(body.error || "Maydonni yangilab bo'lmadi")
      }
      await loadData()
    } catch (updateError) {
      setError(
        updateError instanceof Error
          ? updateError.message
          : "Maydonni yangilab bo'lmadi"
      )
    } finally {
      setSavingId(null)
    }
  }

  const handleDeleteField = async (definitionId: string) => {
    setDeletingId(definitionId)
    setError(null)
    try {
      const response = await fetchWithCsrf(`/api/custom-fields/definitions/${definitionId}`, {
        method: 'DELETE',
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) {
        throw new Error(body.error || "Maydonni o'chirib bo'lmadi")
      }
      await loadData()
    } catch (deleteError) {
      setError(
        deleteError instanceof Error
          ? deleteError.message
          : "Maydonni o'chirib bo'lmadi"
      )
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <CardTitle>Qo'shimcha maydonlar</CardTitle>
          <CardDescription>
            Xizmat yo'nalishi va obyekt turiga qarab maxsus maydonlarni boshqaring.
          </CardDescription>
        </div>
        <div className="flex items-center gap-2">
          <Select
            value={filterServiceTypeId}
            onValueChange={(value) => setFilterServiceTypeId(value as 'all' | string)}
          >
            <SelectTrigger className="h-9 w-[190px]">
              <SelectValue placeholder="Barcha yo'nalishlar" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Barcha yo'nalishlar</SelectItem>
              {serviceTypes.map((serviceType) => (
                <SelectItem key={serviceType.id} value={serviceType.id}>
                  {serviceType.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={filterEntity} onValueChange={(value) => setFilterEntity(value as 'all' | EntityType)}>
            <SelectTrigger className="h-9 w-[160px]">
              <SelectValue placeholder="Barcha turlar" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Barcha turlar</SelectItem>
              {ENTITY_TYPES.map((entityType) => (
                <SelectItem key={entityType.value} value={entityType.value}>
                  {entityType.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Button variant="outline" size="sm" onClick={loadData} disabled={refreshing}>
            {refreshing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            <span className="ml-2">Yangilash</span>
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-6">
        {error ? (
          <div className="rounded-md border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </div>
        ) : null}

        {canEdit ? (
          <div className="space-y-4 rounded-lg border border-border p-4">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-foreground">Xizmat yo'nalishi yaratish</h3>
              <p className="text-xs text-muted-foreground">
                Masalan: Universitet, Viza, Konsalting.
              </p>
            </div>
            <div className="flex gap-2">
              <Input
                value={newServiceTypeName}
                onChange={(event) => setNewServiceTypeName(event.target.value)}
                placeholder="Yangi yo'nalish nomi"
              />
              <Button onClick={handleCreateServiceType} disabled={creatingServiceType}>
                {creatingServiceType ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                <span className="ml-2">Qo'shish</span>
              </Button>
            </div>
          </div>
        ) : null}

        <div className="rounded-lg border border-border">
          <div className="flex items-center justify-between px-4 py-3">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-foreground">Maydon yaratish</h3>
              <p className="text-xs text-muted-foreground">
                Xizmat yo'nalishi va tur kombinatsiyasi uchun kalit noyob bo'ladi.
              </p>
            </div>
            {canEdit ? (
              <Button onClick={handleCreateField} disabled={creatingField}>
                {creatingField ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                <span className="ml-2">Maydon qo'shish</span>
              </Button>
            ) : null}
          </div>

          <Separator />

          <div className="grid gap-4 px-4 py-4 md:grid-cols-2 xl:grid-cols-5">
            <div className="space-y-1">
              <Label>Xizmat yo'nalishi</Label>
              <Select
                value={newField.serviceTypeId}
                onValueChange={(value) =>
                  setNewField((current) => ({ ...current, serviceTypeId: value }))
                }
                disabled={!canEdit}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Tanlang" />
                </SelectTrigger>
                <SelectContent>
                  {getAllowedServiceTypes(newField.entityType).map((serviceType) => (
                    <SelectItem key={serviceType.id} value={serviceType.id}>
                      {serviceType.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Universitet sahifasida ko'rinishi kerak bo'lgan maydonlar uchun shu yerda
                {' '}<strong>Universitet</strong>{' '}yo'nalishini tanlang.
              </p>
            </div>

            <div className="space-y-1">
              <Label>Tur</Label>
              <Select
                value={newField.entityType}
                onValueChange={(value) =>
                  setNewField((current) => {
                    const nextEntityType = value as EntityType
                    if (nextEntityType === 'university' && universityServiceTypeId) {
                      return {
                        ...current,
                        entityType: nextEntityType,
                        serviceTypeId: universityServiceTypeId,
                      }
                    }

                    return { ...current, entityType: nextEntityType }
                  })
                }
                disabled={!canEdit}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Tanlang" />
                </SelectTrigger>
                <SelectContent>
                  {ENTITY_TYPES.map((entityType) => (
                    <SelectItem key={entityType.value} value={entityType.value}>
                      {entityType.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label>Nomi</Label>
              <Input
                value={newField.label}
                onChange={(event) =>
                  setNewField((current) => ({ ...current, label: event.target.value }))
                }
                disabled={!canEdit}
                placeholder="Maydon nomi"
              />
            </div>

            <div className="space-y-1">
              <Label>Turi</Label>
              <Select
                value={newField.type}
                onValueChange={(value) =>
                  setNewField((current) => ({ ...current, type: value as FieldType }))
                }
                disabled={!canEdit}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Tanlang" />
                </SelectTrigger>
                <SelectContent>
                  {FIELD_TYPES.map((fieldType) => (
                    <SelectItem key={fieldType.value} value={fieldType.value}>
                      {fieldType.label}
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
                onChange={(event) =>
                  setNewField((current) => ({
                    ...current,
                    order: Number(event.target.value) || 0,
                  }))
                }
                disabled={!canEdit}
              />
            </div>

            {(newField.type === 'single_select' || newField.type === 'multi_select') ? (
              <div className="space-y-1 md:col-span-2 xl:col-span-4">
                <Label>Variantlar</Label>
                <Input
                  value={newField.options}
                  onChange={(event) =>
                    setNewField((current) => ({ ...current, options: event.target.value }))
                  }
                  disabled={!canEdit}
                  placeholder="Masalan: Active, Passive"
                />
              </div>
            ) : null}

            <div className="flex items-center gap-2 pt-7">
              <Checkbox
                id="new-custom-field-required"
                checked={newField.required}
                disabled={!canEdit}
                onCheckedChange={(checked) =>
                  setNewField((current) => ({ ...current, required: Boolean(checked) }))
                }
              />
              <Label htmlFor="new-custom-field-required" className="cursor-pointer text-sm font-normal">
                Majburiy
              </Label>
            </div>
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-foreground">Mavjud maydonlar</h3>
            {loading ? <span className="text-xs text-muted-foreground">Yuklanmoqda...</span> : null}
          </div>

          {!loading && filteredDefinitions.length === 0 ? (
            <div className="rounded-md border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
              Hozircha mos qo'shimcha maydonlar yo'q.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Xizmat yo'nalishi</TableHead>
                  <TableHead>Tur</TableHead>
                  <TableHead>Kalit</TableHead>
                  <TableHead>Nomi</TableHead>
                  <TableHead>Turi</TableHead>
                  <TableHead>Majburiy</TableHead>
                  <TableHead>Tartib</TableHead>
                  <TableHead>Variantlar</TableHead>
                  {canEdit ? <TableHead className="text-right">Amallar</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredDefinitions.map((definition) => {
                  const draft = edits[definition.id]
                  return (
                    <TableRow key={definition.id}>
                      <TableCell>
                        {canEdit ? (
                          <Select
                            value={draft?.serviceTypeId ?? definition.serviceType.id}
                            disabled={definition.entityType === 'university'}
                            onValueChange={(value) =>
                              setEdits((current) => ({
                                ...current,
                                [definition.id]: {
                                  ...(current[definition.id] ?? {
                                    label: definition.label,
                                    required: definition.required,
                                    order: definition.order,
                                    options: Array.isArray(definition.optionsJson)
                                      ? definition.optionsJson.join(', ')
                                      : '',
                                    serviceTypeId: definition.serviceType.id,
                                  }),
                                  serviceTypeId: value,
                                },
                              }))
                            }
                          >
                            <SelectTrigger className="w-[180px]">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {getAllowedServiceTypes(definition.entityType).map((serviceType) => (
                                <SelectItem key={serviceType.id} value={serviceType.id}>
                                  {serviceType.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : (
                          definition.serviceType.name
                        )}
                      </TableCell>
                      <TableCell>
                        {ENTITY_TYPES.find((entityType) => entityType.value === definition.entityType)?.label}
                      </TableCell>
                      <TableCell className="font-mono text-xs">{definition.key}</TableCell>
                      <TableCell>
                        {canEdit ? (
                          <Input
                            value={draft?.label ?? definition.label}
                            onChange={(event) =>
                              setEdits((current) => ({
                                ...current,
                                [definition.id]: {
                                  ...(current[definition.id] ?? {
                                    label: definition.label,
                                    required: definition.required,
                                    order: definition.order,
                                    options: Array.isArray(definition.optionsJson)
                                      ? definition.optionsJson.join(', ')
                                      : '',
                                    serviceTypeId: definition.serviceType.id,
                                  }),
                                  label: event.target.value,
                                },
                              }))
                            }
                          />
                        ) : (
                          definition.label
                        )}
                      </TableCell>
                      <TableCell>
                        {FIELD_TYPES.find((fieldType) => fieldType.value === definition.type)?.label ?? definition.type}
                      </TableCell>
                      <TableCell>
                        {canEdit ? (
                          <Checkbox
                            checked={draft?.required ?? definition.required}
                            onCheckedChange={(checked) =>
                              setEdits((current) => ({
                                ...current,
                                [definition.id]: {
                                  ...(current[definition.id] ?? {
                                    label: definition.label,
                                    required: definition.required,
                                    order: definition.order,
                                    options: Array.isArray(definition.optionsJson)
                                      ? definition.optionsJson.join(', ')
                                      : '',
                                    serviceTypeId: definition.serviceType.id,
                                  }),
                                  required: Boolean(checked),
                                },
                              }))
                            }
                          />
                        ) : definition.required ? 'Ha' : "Yo'q"}
                      </TableCell>
                      <TableCell>
                        {canEdit ? (
                          <Input
                            type="number"
                            className="w-24"
                            value={draft?.order ?? definition.order}
                            onChange={(event) =>
                              setEdits((current) => ({
                                ...current,
                                [definition.id]: {
                                  ...(current[definition.id] ?? {
                                    label: definition.label,
                                    required: definition.required,
                                    order: definition.order,
                                    options: Array.isArray(definition.optionsJson)
                                      ? definition.optionsJson.join(', ')
                                      : '',
                                    serviceTypeId: definition.serviceType.id,
                                  }),
                                  order: Number(event.target.value) || 0,
                                },
                              }))
                            }
                          />
                        ) : (
                          definition.order
                        )}
                      </TableCell>
                      <TableCell className="min-w-[220px]">
                        {definition.type === 'single_select' || definition.type === 'multi_select' ? (
                          canEdit ? (
                            <Input
                              value={draft?.options ?? ''}
                              onChange={(event) =>
                                setEdits((current) => ({
                                  ...current,
                                  [definition.id]: {
                                    ...(current[definition.id] ?? {
                                      label: definition.label,
                                      required: definition.required,
                                      order: definition.order,
                                      options: Array.isArray(definition.optionsJson)
                                        ? definition.optionsJson.join(', ')
                                        : '',
                                      serviceTypeId: definition.serviceType.id,
                                    }),
                                    options: event.target.value,
                                  },
                                }))
                              }
                            />
                          ) : (
                            (definition.optionsJson ?? []).join(', ')
                          )
                        ) : (
                          <span className="text-muted-foreground">-</span>
                        )}
                      </TableCell>
                      {canEdit ? (
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-2">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleUpdateField(definition)}
                              disabled={savingId === definition.id}
                            >
                              {savingId === definition.id ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Save className="h-4 w-4" />
                              )}
                              <span className="ml-2">Saqlash</span>
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-destructive hover:text-destructive"
                              onClick={() => handleDeleteField(definition.id)}
                              disabled={deletingId === definition.id}
                            >
                              {deletingId === definition.id ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Trash className="h-4 w-4" />
                              )}
                              <span className="ml-2">O'chirish</span>
                            </Button>
                          </div>
                        </TableCell>
                      ) : null}
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

export default CustomFieldsSettings
