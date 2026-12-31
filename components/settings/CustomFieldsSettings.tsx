'use client'

import { Fragment, type ReactNode, useEffect, useMemo, useState } from 'react'
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  type DragEndEvent,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GripVertical, Loader2, Plus, RefreshCw, Save, Trash } from 'lucide-react'
import { toast } from 'sonner'

import { generateCustomFieldKey } from '@/lib/client/custom-fields'
import { withSavedOption } from '@/lib/client/entity-preferences'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import { useWorkspaceSettings } from '@/lib/client/hooks/use-workspace-settings'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { useConfirmDialog } from '@/components/ui/confirm-dialog'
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
import { useUnsavedChanges } from './unsaved-changes'

const ALL_ENTITY_TYPES = [
  { value: 'contact', label: 'Kontakt' },
  { value: 'deal', label: 'Bitim' },
  { value: 'lead', label: 'Lid' },
  { value: 'university', label: 'Universitet' },
] as const

/** Faqat "education" moduli yoqilganda boshqariladigan obyekt turlari */
const EDUCATION_ENTITY_TYPES: ReadonlySet<string> = new Set(['university'])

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

type EntityType = (typeof ALL_ENTITY_TYPES)[number]['value']
type FieldType = (typeof FIELD_TYPES)[number]['value']

const ENTITY_LABELS: Record<EntityType, string> = {
  contact: 'Kontakt',
  deal: 'Bitim',
  lead: 'Lid',
  university: 'Universitet',
}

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
  options: string
  serviceTypeId: string
}

interface CustomFieldUpdatePayload {
  label?: string
  required?: boolean
  options?: string[]
  serviceTypeId?: string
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

function buildEditState(definition: CustomFieldDefinition): EditState {
  return {
    label: definition.label,
    required: definition.required,
    options: Array.isArray(definition.optionsJson) ? definition.optionsJson.join(', ') : '',
    serviceTypeId: definition.serviceType.id,
  }
}

function buildDefinitionGroupKey(definition: CustomFieldDefinition): string {
  return `${definition.serviceType.id}:${definition.entityType}`
}

function compareDefinitions(left: CustomFieldDefinition, right: CustomFieldDefinition): number {
  const serviceTypeCompare = left.serviceType.name.localeCompare(right.serviceType.name, 'uz')
  if (serviceTypeCompare !== 0) {
    return serviceTypeCompare
  }

  const entityCompare = left.entityType.localeCompare(right.entityType, 'uz')
  if (entityCompare !== 0) {
    return entityCompare
  }

  if (left.order !== right.order) {
    return left.order - right.order
  }

  return left.createdAt.localeCompare(right.createdAt)
}

type SortableBindings = Pick<ReturnType<typeof useSortable>, 'attributes' | 'listeners' | 'isDragging'>

interface SortableFieldRowProps {
  children: (bindings: SortableBindings) => ReactNode
  definitionId: string
}

function SortableFieldRow({ children, definitionId }: SortableFieldRowProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: definitionId,
  })

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  }

  return (
    <TableRow
      ref={setNodeRef}
      style={style}
      data-state={isDragging ? 'selected' : undefined}
      className={isDragging ? 'relative z-10 bg-neutral-200/50 dark:bg-neutral-800/50 shadow-sm' : undefined}
    >
      {children({ attributes, listeners, isDragging })}
    </TableRow>
  )
}

function buildGroupTitle(definition: CustomFieldDefinition): string {
  return `${definition.serviceType.name} / ${ENTITY_LABELS[definition.entityType]}`
}

const CustomFieldsSettings = ({ canEdit = false }: CustomFieldsSettingsProps) => {
  const { confirmAsync } = useConfirmDialog()
  const { isEnabled: isWorkspaceModuleEnabled } = useWorkspaceSettings()
  const educationEnabled = isWorkspaceModuleEnabled('education')
  // "Universitet" obyekt turi faqat Ta'lim moduli yoqilganda ko'rsatiladi (ma'lumotlar o'chirilmaydi)
  const manageableEntityTypes = useMemo<ReadonlyArray<(typeof ALL_ENTITY_TYPES)[number]>>(
    () =>
      educationEnabled
        ? ALL_ENTITY_TYPES
        : ALL_ENTITY_TYPES.filter((entityType) => !EDUCATION_ENTITY_TYPES.has(entityType.value)),
    [educationEnabled]
  )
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
  // Faqat foydalanuvchi o'zgartirgan qatorlar — ro'yxat yangilanganda qolgan qoralamalar yo'qolmaydi
  const [edits, setEdits] = useState<Record<string, EditState>>({})
  const [savingId, setSavingId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [savingOrderGroupKey, setSavingOrderGroupKey] = useState<string | null>(null)
  useUnsavedChanges(
    Boolean(newServiceTypeName.trim()) ||
      JSON.stringify(newField) !== JSON.stringify(defaultNewField(newField.serviceTypeId)) ||
      definitions.some((definition) => {
        const draft = edits[definition.id]
        return (
          draft &&
          JSON.stringify({ ...draft, label: draft.label.trim() }) !== JSON.stringify(buildEditState(definition))
        )
      })
  )
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  const updateEditState = (
    definition: CustomFieldDefinition,
    patch: Partial<EditState>
  ) => {
    setEdits((current) => ({
      ...current,
      [definition.id]: {
        ...(current[definition.id] ?? buildEditState(definition)),
        ...patch,
      },
    }))
  }

  const getAllowedServiceTypes = (entityType: EntityType) => {
    if (entityType === 'university') {
      return serviceTypes.filter((serviceType) => serviceType.key === 'university')
    }
    return serviceTypes
  }

  const filteredDefinitions = useMemo(() => {
    return definitions
      .filter((definition) => {
        if (!educationEnabled && EDUCATION_ENTITY_TYPES.has(definition.entityType)) {
          return false
        }
        const matchesEntity = filterEntity === 'all' || definition.entityType === filterEntity
        const matchesServiceType =
          filterServiceTypeId === 'all' || definition.serviceType.id === filterServiceTypeId
        return matchesEntity && matchesServiceType
      })
      .sort(compareDefinitions)
  }, [definitions, educationEnabled, filterEntity, filterServiceTypeId])

  const visibleOrderMap = useMemo(() => {
    const grouped = new Map<string, CustomFieldDefinition[]>()
    for (const definition of filteredDefinitions) {
      const key = buildDefinitionGroupKey(definition)
      const existing = grouped.get(key)
      if (existing) {
        existing.push(definition)
      } else {
        grouped.set(key, [definition])
      }
    }

    const positions = new Map<string, number>()
    for (const items of grouped.values()) {
      items.forEach((definition, index) => {
        positions.set(definition.id, index + 1)
      })
    }

    return positions
  }, [filteredDefinitions])

  const groupedDefinitions = useMemo(() => {
    const groups = new Map<
      string,
      {
        key: string
        title: string
        items: CustomFieldDefinition[]
      }
    >()

    for (const definition of filteredDefinitions) {
      const key = buildDefinitionGroupKey(definition)
      const existingGroup = groups.get(key)
      if (existingGroup) {
        existingGroup.items.push(definition)
        continue
      }

      groups.set(key, {
        key,
        title: buildGroupTitle(definition),
        items: [definition],
      })
    }

    return Array.from(groups.values())
  }, [filteredDefinitions])

  const persistGroupOrder = async (
    groupKey: string,
    reorderedDefinitions: CustomFieldDefinition[]
  ) => {
    setSavingOrderGroupKey(groupKey)
    setError(null)

    try {
      for (const definition of reorderedDefinitions) {
        const response = await fetchWithCsrf(`/api/custom-fields/definitions/${definition.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ order: definition.order }),
        })
        const body = await response.json().catch(() => ({}))
        if (!response.ok) {
          throw new Error(body.error || "Maydon tartibini saqlab bo'lmadi")
        }
      }

      await loadData()
    } catch (reorderError) {
      toast.error(
        reorderError instanceof Error
          ? reorderError.message
          : "Maydon tartibini saqlab bo'lmadi"
      )
      await loadData()
    } finally {
      setSavingOrderGroupKey(null)
    }
  }

  const handleDragEnd = async (event: DragEndEvent) => {
    if (!canEdit) {
      return
    }

    const activeId = String(event.active.id)
    const overId = event.over ? String(event.over.id) : null

    if (!overId || activeId === overId) {
      return
    }

    const activeDefinition = filteredDefinitions.find((definition) => definition.id === activeId)
    const overDefinition = filteredDefinitions.find((definition) => definition.id === overId)
    if (!activeDefinition || !overDefinition) {
      return
    }

    const activeGroupKey = buildDefinitionGroupKey(activeDefinition)
    const overGroupKey = buildDefinitionGroupKey(overDefinition)
    if (activeGroupKey !== overGroupKey) {
      return
    }

    const groupedDefinitions = filteredDefinitions.filter(
      (definition) => buildDefinitionGroupKey(definition) === activeGroupKey
    )
    const activeIndex = groupedDefinitions.findIndex((definition) => definition.id === activeId)
    const overIndex = groupedDefinitions.findIndex((definition) => definition.id === overId)

    if (activeIndex === -1 || overIndex === -1 || activeIndex === overIndex) {
      return
    }

    const reorderedGroup = arrayMove(groupedDefinitions, activeIndex, overIndex).map(
      (definition, index) => ({
        ...definition,
        order: index,
      })
    )
    const orderById = new Map(reorderedGroup.map((definition) => [definition.id, definition.order]))

    setDefinitions((current) =>
      current.map((definition) =>
        orderById.has(definition.id)
          ? { ...definition, order: orderById.get(definition.id) ?? definition.order }
          : definition
      )
    )

    await persistGroupOrder(activeGroupKey, reorderedGroup)
  }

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
        throw new Error(definitionsBody.error || "Qo'shimcha maydonlarni yuklashda xatolik")
      }
      if (!serviceTypesRes.ok) {
        throw new Error(serviceTypesBody.error || "Xizmat yo'nalishlarini yuklashda xatolik")
      }

      const nextDefinitions = Array.isArray(definitionsBody.definitions)
        ? definitionsBody.definitions
        : []
      const nextServiceTypes = Array.isArray(serviceTypesBody.serviceTypes)
        ? serviceTypesBody.serviceTypes
        : []

      setDefinitions(nextDefinitions)
      setServiceTypes(nextServiceTypes)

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
      setError("Xizmat yo'nalishi nomini kiriting")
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
        // "Universitet" turiga faqat o'z yo'nalishi mos keladi
        setNewField((current) =>
          current.entityType === 'university' ? current : { ...current, serviceTypeId: body.serviceType.id }
        )
        setFilterServiceTypeId(body.serviceType.id)
        // Server takror nomda yangisini yaratmaydi, mavjudini 200 bilan qaytaradi
        if (response.status !== 201) toast.info(`"${body.serviceType.name}" yo'nalishi allaqachon bor`)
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
    const key = generateCustomFieldKey(newField.label)
    if (!newField.label.trim() || !newField.serviceTypeId) {
      setError("Xizmat yo'nalishi va maydon nomini kiriting")
      return
    }
    if (!key) {
      setError("Maydon nomida kamida bitta harf yoki raqam bo'lishi kerak")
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
      const nextOrder =
        definitions
          .filter(
            (definition) =>
              definition.entityType === newField.entityType &&
              definition.serviceType.id === newField.serviceTypeId
          )
          .reduce((maxOrder, definition) => Math.max(maxOrder, definition.order), -1) + 1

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
          order: nextOrder,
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

    const payload: CustomFieldUpdatePayload = {}
    if (draft.label.trim() !== definition.label) payload.label = draft.label.trim()
    if (draft.required !== definition.required) payload.required = draft.required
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
      setEdits(({ [definition.id]: _saved, ...rest }) => rest)
      toast.success('Maydon saqlandi')
    } catch (updateError) {
      toast.error(
        updateError instanceof Error
          ? updateError.message
          : "Maydonni yangilab bo'lmadi"
      )
    } finally {
      setSavingId(null)
    }
  }

  const handleDeleteField = async (definition: CustomFieldDefinition) => {
    const confirmed = await confirmAsync({
      title: "Maydonni o'chirish",
      message: `"${definition.label}" maydoni va unda saqlangan barcha qiymatlar butunlay o'chiriladi. Buni ortga qaytarib bo'lmaydi.`,
      confirmLabel: "O'chirish",
      cancelLabel: 'Bekor qilish',
      variant: 'destructive',
    })
    if (!confirmed) return

    setDeletingId(definition.id)
    setError(null)
    try {
      const response = await fetchWithCsrf(`/api/custom-fields/definitions/${definition.id}`, {
        method: 'DELETE',
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) {
        throw new Error(body.error || "Maydonni o'chirib bo'lmadi")
      }
      await loadData()
    } catch (deleteError) {
      toast.error(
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
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={filterServiceTypeId}
            onValueChange={(value) => setFilterServiceTypeId(value as 'all' | string)}
          >
            <SelectTrigger className="h-9 w-[190px]" aria-label="Xizmat yo'nalishi bo'yicha filtr">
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
            <SelectTrigger className="h-9 w-44" aria-label="Tur bo'yicha filtr">
              <SelectValue placeholder="Barcha turlar" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Barcha turlar</SelectItem>
              {manageableEntityTypes.map((entityType) => (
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
              <h3 className="text-sm font-semibold text-neutral-950 dark:text-neutral-50">Xizmat yo'nalishi yaratish</h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Masalan: Konsalting, Yetkazib berish, Servis xizmati.
              </p>
            </div>
            <div className="flex gap-2">
              <Input
                value={newServiceTypeName}
                onChange={(event) => setNewServiceTypeName(event.target.value)}
                placeholder="Yangi yo'nalish nomi"
                aria-label="Yangi yo'nalish nomi"
              />
              <Button onClick={handleCreateServiceType} disabled={creatingServiceType}>
                {creatingServiceType ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                <span className="ml-2">Qo'shish</span>
              </Button>
            </div>
          </div>
        ) : (
          <div className="rounded-md border border-border bg-neutral-200/30 dark:bg-neutral-800/30 px-3 py-2 text-sm text-neutral-500 dark:text-neutral-400">
            Maydonlarni ko'rish mumkin, lekin o'zgartirish uchun &quot;Sozlamalarni tahrirlash&quot; huquqi kerak.
          </div>
        )}

        {canEdit ? (
          <div className="rounded-lg border border-border">
            <div className="flex items-center justify-between px-4 py-3">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-neutral-950 dark:text-neutral-50">Maydon yaratish</h3>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  Xizmat yo'nalishi va tur kombinatsiyasi uchun kalit noyob bo'ladi.
                </p>
              </div>
              <Button onClick={handleCreateField} disabled={creatingField}>
                {creatingField ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                <span className="ml-2">Maydon qo'shish</span>
              </Button>
            </div>

            <Separator />

            <div className="grid gap-4 px-4 py-4 md:grid-cols-2 xl:grid-cols-4">
              <div className="space-y-1">
                <Label htmlFor="new-custom-field-service-type">Xizmat yo'nalishi</Label>
                <Select
                  value={newField.serviceTypeId}
                  onValueChange={(value) =>
                    setNewField((current) => ({ ...current, serviceTypeId: value }))
                  }
                >
                  <SelectTrigger id="new-custom-field-service-type">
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
                {educationEnabled ? (
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    Universitet sahifasida ko'rinishi kerak bo'lgan maydonlar uchun shu yerda
                    {' '}<strong>Universitet</strong>{' '}yo'nalishini tanlang.
                  </p>
                ) : null}
              </div>

              <div className="space-y-1">
                <Label htmlFor="new-custom-field-entity">Tur</Label>
                <Select
                  value={newField.entityType}
                  onValueChange={(value) => {
                    const entityType = value as EntityType
                    const allowed = getAllowedServiceTypes(entityType)
                    setNewField((current) => ({
                      ...current,
                      entityType,
                      serviceTypeId: allowed.some((serviceType) => serviceType.id === current.serviceTypeId)
                        ? current.serviceTypeId
                        : allowed[0]?.id ?? '',
                    }))
                  }}
                >
                  <SelectTrigger id="new-custom-field-entity">
                    <SelectValue placeholder="Tanlang" />
                  </SelectTrigger>
                  <SelectContent>
                    {manageableEntityTypes.map((entityType) => (
                      <SelectItem key={entityType.value} value={entityType.value}>
                        {entityType.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="new-custom-field-label">Nomi</Label>
                <Input
                  id="new-custom-field-label"
                  value={newField.label}
                  onChange={(event) =>
                    setNewField((current) => ({ ...current, label: event.target.value }))
                  }
                  placeholder="Maydon nomi"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="new-custom-field-type">Maydon turi</Label>
                <Select
                  value={newField.type}
                  onValueChange={(value) =>
                    setNewField((current) => ({ ...current, type: value as FieldType }))
                  }
                >
                  <SelectTrigger id="new-custom-field-type">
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

              {(newField.type === 'single_select' || newField.type === 'multi_select') ? (
                <div className="space-y-1 md:col-span-2 xl:col-span-3">
                  <Label htmlFor="new-custom-field-options">Variantlar</Label>
                  <Input
                    id="new-custom-field-options"
                    value={newField.options}
                    onChange={(event) =>
                      setNewField((current) => ({ ...current, options: event.target.value }))
                    }
                    placeholder="Masalan: Active, Passive"
                  />
                </div>
              ) : null}

              <div className="flex items-center gap-2 pt-7 xl:col-span-1">
                <Checkbox
                  id="new-custom-field-required"
                  checked={newField.required}
                  onCheckedChange={(checked) =>
                    setNewField((current) => ({ ...current, required: Boolean(checked) }))
                  }
                />
                <Label htmlFor="new-custom-field-required" className="cursor-pointer text-sm font-normal">
                  Majburiy
                </Label>
              </div>

              <div className="rounded-lg border border-dashed border-border bg-neutral-200/20 dark:bg-neutral-800/20 px-3 py-2 text-xs text-neutral-500 dark:text-neutral-400 md:col-span-2 xl:col-span-4">
                Tartib yangi maydon qo'shilgandan keyin pastdagi jadvalda sichqoncha bilan sudrab o'zgartiriladi.
              </div>
            </div>
          </div>
        ) : null}

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-neutral-950 dark:text-neutral-50">Mavjud maydonlar</h3>
            {loading ? <span className="text-xs text-neutral-500 dark:text-neutral-400">Yuklanmoqda...</span> : null}
          </div>

          {!loading && filteredDefinitions.length === 0 ? (
            <div className="rounded-md border border-dashed border-border px-4 py-8 text-center text-sm text-neutral-500 dark:text-neutral-400">
              Hozircha mos qo'shimcha maydonlar yo'q.
            </div>
          ) : (
            <div className="space-y-3">
              {canEdit ? (
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  Maydon tartibini sudrab o'zgartiring. Tartib bir xil xizmat yo'nalishi va tur guruhi ichida saqlanadi.
                </p>
              ) : null}
              <div className="overflow-hidden rounded-xl border border-border bg-neutral-50 dark:bg-neutral-900">
                <DndContext
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  onDragEnd={(event) => {
                    void handleDragEnd(event)
                  }}
                >
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-neutral-200/30 dark:bg-neutral-800/30">
                        {canEdit ? <TableHead className="w-14">Tartib</TableHead> : null}
                        <TableHead>Xizmat yo'nalishi</TableHead>
                        <TableHead>Tur</TableHead>
                        <TableHead>Kalit</TableHead>
                        <TableHead>Nomi</TableHead>
                        <TableHead>Maydon turi</TableHead>
                        <TableHead>Majburiy</TableHead>
                        <TableHead>Variantlar</TableHead>
                        {canEdit ? <TableHead className="text-right">Amallar</TableHead> : null}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {groupedDefinitions.map((group) => (
                        <Fragment key={group.key}>
                          <TableRow className="bg-neutral-200/15 dark:bg-neutral-800/15 hover:bg-neutral-200 dark:hover:bg-neutral-800/15">
                            <TableCell
                              colSpan={canEdit ? 9 : 7}
                              className="border-y px-4 py-2 text-xs font-semibold uppercase tracking-[0.12em] text-neutral-500 dark:text-neutral-400"
                            >
                              {group.title}
                            </TableCell>
                          </TableRow>

                          <SortableContext
                            items={group.items.map((definition) => definition.id)}
                            strategy={verticalListSortingStrategy}
                          >
                            {group.items.map((definition) => {
                              const draft = edits[definition.id] ?? buildEditState(definition)
                              const isSavingOrder = savingOrderGroupKey === group.key

                              return (
                                <SortableFieldRow key={definition.id} definitionId={definition.id}>
                                  {({ attributes, listeners }) => (
                                    <>
                                      {canEdit ? (
                                        <TableCell>
                                          <div className="flex items-center gap-2">
                                            <Button
                                              type="button"
                                              variant="ghost"
                                              size="icon"
                                              className="h-8 w-8 cursor-grab active:cursor-grabbing"
                                              disabled={isSavingOrder}
                                              aria-label={`${definition.label}: tartibni o'zgartirish`}
                                              {...attributes}
                                              {...listeners}
                                            >
                                              {isSavingOrder ? (
                                                <Loader2 className="h-4 w-4 animate-spin" />
                                              ) : (
                                                <GripVertical className="h-4 w-4 text-neutral-500 dark:text-neutral-400" />
                                              )}
                                            </Button>
                                            <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                                              {visibleOrderMap.get(definition.id) ?? definition.order + 1}
                                            </span>
                                          </div>
                                        </TableCell>
                                      ) : null}
                                      <TableCell>
                                        {canEdit ? (
                                          <Select
                                            value={draft.serviceTypeId}
                                            disabled={definition.entityType === 'university'}
                                            onValueChange={(value) =>
                                              updateEditState(definition, { serviceTypeId: value })
                                            }
                                          >
                                            <SelectTrigger className="w-45" aria-label={`${definition.label}: xizmat yo'nalishi`}>
                                              <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                              {withSavedOption(
                                                getAllowedServiceTypes(definition.entityType),
                                                definition.serviceType
                                              ).map((serviceType) => (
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
                                      <TableCell>{ENTITY_LABELS[definition.entityType]}</TableCell>
                                      <TableCell className="font-mono text-xs">{definition.key}</TableCell>
                                      <TableCell className="min-w-40">
                                        {canEdit ? (
                                          <Input
                                            aria-label={`${definition.label}: nomi`}
                                            value={draft.label}
                                            onChange={(event) =>
                                              updateEditState(definition, { label: event.target.value })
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
                                            aria-label={`${definition.label}: majburiy`}
                                            checked={draft.required}
                                            onCheckedChange={(checked) =>
                                              updateEditState(definition, { required: Boolean(checked) })
                                            }
                                          />
                                        ) : definition.required ? 'Ha' : "Yo'q"}
                                      </TableCell>
                                      <TableCell className="min-w-60">
                                        {definition.type === 'single_select' || definition.type === 'multi_select' ? (
                                          canEdit ? (
                                            <Input
                                              aria-label={`${definition.label}: variantlar`}
                                              value={draft.options}
                                              onChange={(event) =>
                                                updateEditState(definition, { options: event.target.value })
                                              }
                                            />
                                          ) : (
                                            (definition.optionsJson ?? []).join(', ')
                                          )
                                        ) : (
                                          <span className="text-neutral-500 dark:text-neutral-400">-</span>
                                        )}
                                      </TableCell>
                                      {canEdit ? (
                                        <TableCell className="text-right">
                                          <div className="flex justify-end gap-2">
                                            <Button
                                              size="sm"
                                              variant="outline"
                                              onClick={() => handleUpdateField(definition)}
                                              disabled={savingId === definition.id || isSavingOrder}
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
                                              onClick={() => handleDeleteField(definition)}
                                              disabled={deletingId === definition.id || isSavingOrder}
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
                                    </>
                                  )}
                                </SortableFieldRow>
                              )
                            })}
                          </SortableContext>
                        </Fragment>
                      ))}
                    </TableBody>
                  </Table>
                </DndContext>
              </div>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

export default CustomFieldsSettings
