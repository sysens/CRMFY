'use client'

import React, { useMemo, useState, useEffect, useCallback } from 'react'
import { X, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { useConfirmDialog } from '@/components/ui/confirm-dialog'
import { Input } from '@/components/ui/input'
import { MemberPicker } from '@/components/ui/MemberPicker'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { CustomFieldValueInput } from '@/components/custom-fields/CustomFieldValueInput'
import { toast } from 'sonner'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import { api } from '@/lib/client/api'
import { resolveErrorToastMessage } from '@/lib/client/error-handling'
import { useWorkspaceSettings } from '@/lib/client/hooks/use-workspace-settings'
import type { CustomFieldDefinition } from '@/lib/types/inbox'
import type { CustomFieldFormValue } from '@/lib/client/custom-fields'
import {
  fetchServiceTypes,
  fetchUniversitiesForPreference,
  fetchUniversityDetails,
  type ServiceTypeOption,
  type UniversityOption,
  type UniversityDetails,
} from '@/lib/client/entity-preferences'
import {
  buildCustomFieldPayload,
  getMissingRequiredCustomFields,
} from '@/lib/client/custom-fields'
import { deriveProgramDegreeOptions } from '@/lib/program-degrees'

interface CreateLeadModalProps {
  onClose: () => void
  onCreated: () => void
  pipelineId?: string | null
  initialStageId?: string | null
  /** leads:edit_all — bo'lmasa server faqat o'ziga biriktirishga ruxsat beradi */
  canAssignOwner: boolean
  canCreateStage: boolean
}

interface LeadSource {
  id: string
  name: string
}

interface LeadStage {
  id: string
  name: string
  color: string
  isCustom?: boolean
  isConversion?: boolean
}

/** Server xatosi qaysi maydonniki ekanini foydalanuvchi ko'radigan nom bilan aytish uchun */
const FIELD_LABELS: Record<string, string> = {
  title: 'Sarlavha',
  firstName: 'Ism',
  lastName: 'Familya',
  phone: 'Telefon',
  email: 'Email',
  username: 'Username',
}

function isSingleSelectCustomField(field: CustomFieldDefinition): boolean {
  return field.type === 'single_select'
}

/** "Saralanmaganlar" kirish navbati — qo'lda yaratilgan lid odatda birinchi ish bosqichiga tushadi */
function findDefaultStageId(stages: LeadStage[]): string | undefined {
  return (stages.find((stage) => stage.id !== 'UNASSIGNED') ?? stages[0])?.id
}

export const CreateLeadModal = ({
  onClose,
  onCreated,
  pipelineId,
  initialStageId,
  canAssignOwner,
  canCreateStage,
}: CreateLeadModalProps) => {
  const { confirmAsync } = useConfirmDialog()
  const { isEnabled } = useWorkspaceSettings()
  const isEducationEnabled = isEnabled('education')
  const [formData, setFormData] = useState({
    title: '',
    firstName: '',
    lastName: '',
    username: '',
    phone: '',
    email: '',
    leadSourceId: '',
    ownerId: '',
    status: initialStageId ?? '',
  })
  const [isSaving, setIsSaving] = useState(false)
  const [leadSources, setLeadSources] = useState<LeadSource[]>([])
  const [leadStages, setLeadStages] = useState<LeadStage[]>([])
  const [newStageName, setNewStageName] = useState('')
  const [isCreatingStage, setIsCreatingStage] = useState(false)
  const [customFields, setCustomFields] = useState<CustomFieldDefinition[]>([])
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, CustomFieldFormValue>>({})
  const [serviceTypes, setServiceTypes] = useState<ServiceTypeOption[]>([])
  const [serviceTypeId, setServiceTypeId] = useState('')
  const [universities, setUniversities] = useState<UniversityOption[]>([])
  const [universityId, setUniversityId] = useState('')
  const [selectedUniversityDetails, setSelectedUniversityDetails] = useState<UniversityDetails | null>(null)
  const [facultyId, setFacultyId] = useState('')
  const [programDegree, setProgramDegree] = useState('')
  const [programId, setProgramId] = useState('')

  const selectedServiceType = useMemo(
    () => serviceTypes.find((serviceType) => serviceType.id === serviceTypeId) ?? null,
    [serviceTypes, serviceTypeId]
  )
  const selectedServiceTypeKey = selectedServiceType?.key ?? 'general'
  // Universitet/fakultet/dastur tanlovi faqat "education" moduli yoqilgan workspace'larda.
  const isUniversityServiceType = isEducationEnabled && selectedServiceTypeKey === 'university'
  const faculties = selectedUniversityDetails?.faculties ?? []
  const programs = useMemo(() => selectedUniversityDetails?.programs ?? [], [selectedUniversityDetails])
  const programDegreeOptions = useMemo(() => deriveProgramDegreeOptions(programs), [programs])
  const programsByDegree = programs.filter((program) => {
    const matchesDegree = programDegree ? program.degree === programDegree : true
    const matchesFaculty = facultyId ? program.facultyId === facultyId : true
    return matchesDegree && matchesFaculty
  })
  const leadingSelectCount = customFields.slice(0, 3).filter(isSingleSelectCustomField).length
  const compactSelectCount =
    customFields.slice(0, leadingSelectCount).every(isSingleSelectCustomField)
      ? leadingSelectCount >= 3
        ? 3
        : leadingSelectCount >= 2
          ? 2
          : 0
      : 0
  const customFieldGridClassName =
    compactSelectCount === 3
      ? 'grid grid-cols-1 gap-3 lg:grid-cols-3'
      : 'grid grid-cols-1 gap-3 sm:grid-cols-2'
  const defaultServiceTypeId = useMemo(() => {
    const general = serviceTypes.find((serviceType) => serviceType.key === 'general')
    return general?.id || serviceTypes[0]?.id || ''
  }, [serviceTypes])
  const defaultStageId = findDefaultStageId(leadStages) ?? 'NEW'
  const isStagePreset = Boolean(initialStageId)
  const hasUnsavedChanges =
    Boolean(formData.title.trim()) ||
    Boolean(formData.firstName.trim()) ||
    Boolean(formData.lastName.trim()) ||
    Boolean(formData.username.trim()) ||
    Boolean(formData.phone.trim()) ||
    Boolean(formData.email.trim()) ||
    Boolean(formData.leadSourceId) ||
    Boolean(formData.ownerId) ||
    Boolean(newStageName.trim()) ||
    Boolean(universityId || facultyId || programDegree || programId) ||
    (serviceTypeId ? serviceTypeId !== defaultServiceTypeId : false) ||
    (!isStagePreset && formData.status ? formData.status !== defaultStageId : false) ||
    Object.values(customFieldValues).some((value) => {
      if (value === null || value === undefined) return false
      if (typeof value === 'string') return value.trim().length > 0
      if (typeof value === 'number' || typeof value === 'boolean') return true
      if (Array.isArray(value)) return value.length > 0
      return Object.keys(value).length > 0
    })

  const attemptClose = async () => {
    if (!hasUnsavedChanges) {
      onClose()
      return
    }

    const confirmed = await confirmAsync({
      title: "Saqlanmagan o'zgarishlar",
      message: "Kiritilgan ma'lumotlar saqlanmagan. Modalni yopishni xohlaysizmi?",
      confirmLabel: 'Yopish',
      cancelLabel: 'Qolish',
      variant: 'destructive',
    })

    if (confirmed) {
      onClose()
    }
  }

  useEffect(() => {
    fetch('/api/lead-sources?active=true', { credentials: 'include' })
      .then(res => res.json())
      .then(data => {
        if (data.sources && Array.isArray(data.sources)) {
          setLeadSources(data.sources)
        } else {
          setLeadSources([])
        }
      })
      .catch(() => setLeadSources([]))
  }, [])

  useEffect(() => {
    void fetchServiceTypes()
      .then((types) => {
        setServiceTypes(types)
        if (types.length === 0) return
        const general = types.find((serviceType) => serviceType.key === 'general')
        setServiceTypeId((current) => current || general?.id || types[0].id)
      })
      .catch(() => setServiceTypes([]))
  }, [])

  const definitionsKey = `${serviceTypeId}:${selectedServiceTypeKey}`
  const [prevDefinitionsKey, setPrevDefinitionsKey] = useState(definitionsKey)
  if (definitionsKey !== prevDefinitionsKey) {
    setPrevDefinitionsKey(definitionsKey)
    setCustomFields([])
  }

  useEffect(() => {
    if (!serviceTypeId) return

    // Kechikkan javob endi tanlanmagan yo'nalish maydonlarini qaytarib qo'ymasligi uchun
    let cancelled = false
    void api.request<{ definitions?: CustomFieldDefinition[] }>(
      `/api/custom-fields/definitions?entityType=lead&serviceTypeKey=${encodeURIComponent(selectedServiceTypeKey)}`
    )
      .then((data) => {
        if (!cancelled) setCustomFields(data.definitions || [])
      })
      .catch(() => {
        if (!cancelled) setCustomFields([])
      })
    return () => {
      cancelled = true
    }
  }, [serviceTypeId, selectedServiceTypeKey])

  // Xizmat turi yoki universitet almashsa, unga bog'liq tanlovlar tozalanadi
  const universityKey = isUniversityServiceType ? universityId : null
  const [prevUniversityKey, setPrevUniversityKey] = useState(universityKey)
  if (universityKey !== prevUniversityKey) {
    setPrevUniversityKey(universityKey)
    if (universityKey === null) setUniversityId('')
    if (!universityKey) setSelectedUniversityDetails(null)
    setFacultyId('')
    setProgramDegree('')
    setProgramId('')
  }

  useEffect(() => {
    if (!isUniversityServiceType) return

    void fetchUniversitiesForPreference()
      .then((items) => setUniversities(items))
      .catch(() => setUniversities([]))
  }, [isUniversityServiceType])

  useEffect(() => {
    if (!isUniversityServiceType || !universityId) return

    let cancelled = false
    void fetchUniversityDetails(universityId)
      .then((details) => {
        if (!cancelled) setSelectedUniversityDetails(details)
      })
      .catch(() => {
        if (!cancelled) setSelectedUniversityDetails(null)
      })
    return () => {
      cancelled = true
    }
  }, [isUniversityServiceType, universityId])

  const loadLeadStages = useCallback(() => {
    const params = pipelineId ? `?pipelineId=${encodeURIComponent(pipelineId)}` : ''
    return api
      .request<{ stages?: LeadStage[] }>(`/api/leads/stages${params}`)
      .then((data) => {
        // "Bitimga o'tdi" bosqichiga lid faqat konvertatsiya (bitim yaratish) orqali tushadi.
        const stages: LeadStage[] = (Array.isArray(data.stages) ? data.stages : []).filter(
          (stage) => !stage.isConversion
        )
        setLeadStages(stages)
        setFormData((prev) => {
          // initialStageId mavjud va stages ro'yxatida bor bo'lsa — uni saqlaymiz
          if (initialStageId && stages.some((stage) => stage.id === initialStageId)) {
            return prev.status === initialStageId ? prev : { ...prev, status: initialStageId }
          }
          // Aks holda joriy status stages ichida bo'lmasa, standart bosqichni tanlaymiz
          const defaultId = findDefaultStageId(stages)
          if (defaultId && !stages.some((stage) => stage.id === prev.status)) {
            return { ...prev, status: defaultId }
          }
          return prev
        })
      })
      .catch((error: unknown) => {
        const message = resolveErrorToastMessage(error, "Bosqichlar ro'yxatini yuklashda xatolik")
        if (message) toast.error(message)
        setLeadStages([])
      })
  }, [pipelineId, initialStageId])

  useEffect(() => {
    void loadLeadStages()
  }, [loadLeadStages])

  const handleCreateStage = async () => {
    const stageName = newStageName.trim()
    if (!stageName) {
      toast.error("Bosqich nomini kiriting")
      return
    }
    if (!pipelineId) {
      toast.error("Avval voronka tanlang")
      return
    }

    setIsCreatingStage(true)
    try {
      const data = await api.request<{ stage?: LeadStage }>('/api/leads/stages', {
        method: 'POST',
        body: JSON.stringify({
          name: stageName,
          pipelineId,
        }),
      })
      const createdStage = data.stage
      if (createdStage) {
        setLeadStages((prev) => [...prev, createdStage])
        setFormData((prev) => ({ ...prev, status: createdStage.id }))
      } else {
        await loadLeadStages()
      }
      setNewStageName('')
      toast.success("Yangi bosqich yaratildi")
    } catch (error) {
      const message = resolveErrorToastMessage(error, "Bosqich yaratishda xatolik")
      if (message) toast.error(message)
    } finally {
      setIsCreatingStage(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!formData.title.trim() && !formData.firstName.trim() && !formData.lastName.trim()) {
      toast.error('Sarlavha yoki ism-familyani kiriting')
      return
    }

    const missingRequiredFields = getMissingRequiredCustomFields(customFields, customFieldValues)
    if (missingRequiredFields.length > 0) {
      // Yuqoridagi standart inputlar bilan adashtirmaslik uchun aniq prefiks
      toast.error(
        `Qo'shimcha majburiy maydonlar to'ldirilmagan: ${missingRequiredFields.join(', ')}`
      )
      return
    }

    setIsSaving(true)
    try {
      const payload = {
        title: formData.title || null,
        firstName: formData.firstName || null,
        lastName: formData.lastName || null,
        name: [formData.firstName.trim(), formData.lastName.trim()].filter(Boolean).join(' ') || null,
        username: formData.username.trim() || null,
        phone: formData.phone || null,
        email: formData.email || null,
        serviceTypeId: serviceTypeId || null,
        // "education" moduli o'chiq bo'lsa ta'lim maydonlarini umuman yubormaymiz.
        ...(isEducationEnabled
          ? {
              universityId: isUniversityServiceType ? universityId || null : null,
              facultyId: isUniversityServiceType ? facultyId || null : null,
              programId: isUniversityServiceType ? programId || null : null,
            }
          : {}),
        pipelineId: pipelineId || null,
        leadSourceId: formData.leadSourceId.trim() ? formData.leadSourceId : (null as string | null),
        ownerId: formData.ownerId.trim() ? formData.ownerId : (null as string | null),
        // Bo'sh stringni yubormaymiz — zod .min(1) ni triggerlamasligi uchun
        // undefined yuboramiz, backend default stage'ni o'rnatadi.
        status: formData.status.trim() ? formData.status.trim() : undefined,
        // Boshqa yo'nalish maydonlari yuborilsa server butun so'rovni rad etadi
        customFields: buildCustomFieldPayload(customFieldValues, customFields).filter(({ fieldId }) =>
          customFields.some((definition) => definition.id === fieldId)
        ),
      }
      const res = await fetchWithCsrf('/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })
      if (!res.ok) {
        // Server xatosi matnini extract qilib, foydalanuvchiga aniq xabar beramiz
        const body = (await res.json().catch(() => null)) as
          | { error?: string; issues?: { fieldErrors?: Record<string, string[]> } }
          | null
        const fieldErrors = body?.issues?.fieldErrors
        if (fieldErrors && Object.keys(fieldErrors).length > 0) {
          const summary = Object.entries(fieldErrors)
            .map(([field, errors]) => (FIELD_LABELS[field] ? `${FIELD_LABELS[field]}: ` : '') + errors.join(', '))
            .join('; ')
          throw new Error(summary)
        }
        throw new Error(body?.error || 'Lid yaratishda xatolik')
      }
      toast.success('Yangi lid yaratildi')
      onCreated()
      onClose()
    } catch (error) {
      toast.error(resolveErrorToastMessage(error, 'Lid yaratishda xatolik'))
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(nextOpen) => !nextOpen && void attemptClose()}>
      <DialogContent
        showCloseButton={false}
        className="z-[60] !flex max-h-[90vh] max-w-2xl flex-col overflow-hidden rounded-xl border-border/80 bg-neutral-50 dark:bg-neutral-900 p-0 shadow-xl"
        onEscapeKeyDown={(event) => {
          event.preventDefault()
          void attemptClose()
        }}
        onPointerDownOutside={(event) => {
          // Outside-click'da Radix overlay'ini bloklab qolmasligi uchun
          // default close'ni preventDefault qilamiz va o'zimiz attemptClose orqali boshqaramiz.
          event.preventDefault()
          void attemptClose()
        }}
        onInteractOutside={(event) => {
          event.preventDefault()
        }}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-border/60 bg-neutral-50/85 dark:bg-neutral-900/65 px-6 py-5">
          <DialogTitle className="text-base font-bold text-neutral-950 dark:text-neutral-50 uppercase tracking-tight">Yangi lid qo'shish</DialogTitle>
          <Button variant="ghost" size="icon" aria-label="Yopish" onClick={() => void attemptClose()} className="rounded-full hover:bg-neutral-200 dark:hover:bg-neutral-800">
            <X size={20} />
          </Button>
        </div>
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col bg-[radial-gradient(circle_at_top,hsl(var(--primary)/0.04),transparent_28%)]">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-6">
          <div className="space-y-1">
            <label htmlFor="create-lead-title" className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase">Sarlavha (yoki ism-familya zarur)</label>
            <Input
              id="create-lead-title"
              placeholder="Masalan: Yangi mijoz so'rovi" 
              value={formData.title} 
              onChange={e => setFormData({...formData, title: e.target.value})}
              autoFocus
              className="bg-neutral-50 dark:bg-neutral-950 border-border"
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1">
              <label htmlFor="create-lead-first-name" className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase">Ism</label>
              <Input
                id="create-lead-first-name"
                placeholder="Ism" 
                value={formData.firstName} 
                onChange={e => setFormData({...formData, firstName: e.target.value})}
                className="bg-neutral-50 dark:bg-neutral-950 border-border"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="create-lead-last-name" className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase">Familya</label>
              <Input
                id="create-lead-last-name"
                placeholder="Familya" 
                value={formData.lastName} 
                onChange={e => setFormData({...formData, lastName: e.target.value})}
                className="bg-neutral-50 dark:bg-neutral-950 border-border"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1">
              <label htmlFor="create-lead-phone" className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase">Telefon</label>
              <Input
                id="create-lead-phone"
                placeholder="+998..." 
                value={formData.phone} 
                onChange={e => setFormData({...formData, phone: e.target.value})}
                className="bg-neutral-50 dark:bg-neutral-950 border-border"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="create-lead-email" className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase">Email</label>
              <Input
                id="create-lead-email"
                placeholder="example@mail.com" 
                value={formData.email} 
                onChange={e => setFormData({...formData, email: e.target.value})}
                className="bg-neutral-50 dark:bg-neutral-950 border-border"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1">
              <label htmlFor="create-lead-username" className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase">Username (messenjer manbasi bilan)</label>
              <Input
                id="create-lead-username"
                placeholder="@username"
                value={formData.username}
                onChange={e => setFormData({ ...formData, username: e.target.value })}
                className="bg-neutral-50 dark:bg-neutral-950 border-border"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="create-lead-source" className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase">Manba</label>
              <Select
                value={formData.leadSourceId || undefined}
                onValueChange={val => setFormData({ ...formData, leadSourceId: val })}
              >
                <SelectTrigger id="create-lead-source" className="bg-neutral-50 dark:bg-neutral-950 border-border w-full">
                  <SelectValue placeholder="Manbani tanlang" />
                </SelectTrigger>
                <SelectContent className="z-[70]">
                  {leadSources.map(s => (
                    <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            {canAssignOwner ? (
              <div className="space-y-1">
                <label htmlFor="create-lead-owner" className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase">Mas'ul xodim</label>
                <MemberPicker
                  id="create-lead-owner"
                  value={formData.ownerId ? { id: formData.ownerId, name: null } : null}
                  onChange={(member) => setFormData((prev) => ({ ...prev, ownerId: member?.id || '' }))}
                  placeholder="Bo'sh qoldirilsa joriy foydalanuvchi tanlanadi"
                  purpose="lead_owner"
                />
              </div>
            ) : null}
            <div className="space-y-1">
              <label htmlFor="create-lead-service-type" className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase">Xizmat yo'nalishi</label>
              <Select
                value={serviceTypeId || undefined}
                onValueChange={setServiceTypeId}
              >
                <SelectTrigger id="create-lead-service-type" className="bg-neutral-50 dark:bg-neutral-950 border-border w-full">
                  <SelectValue placeholder="Yo'nalishni tanlang" />
                </SelectTrigger>
                <SelectContent className="z-[70]">
                  {serviceTypes.map((serviceType) => (
                    <SelectItem key={serviceType.id} value={serviceType.id}>
                      {serviceType.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {!isStagePreset ? (
              <div className="space-y-1">
                <label htmlFor="create-lead-stage" className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase">Bosqich</label>
                <Select
                  value={formData.status}
                  onValueChange={val => setFormData({ ...formData, status: val })}
                >
                  <SelectTrigger id="create-lead-stage" className="bg-neutral-50 dark:bg-neutral-950 border-border w-full">
                    <SelectValue placeholder="Bosqichni tanlang" />
                  </SelectTrigger>
                  <SelectContent className="z-[70]">
                    {leadStages.map((stage) => (
                      <SelectItem key={stage.id} value={stage.id}>
                        {stage.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
          </div>

          {isUniversityServiceType ? (
            <div className="space-y-3 rounded-2xl border border-border/60 bg-neutral-200/20 dark:bg-neutral-800/20 p-4">
              <p className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase">
                Universitet tanlovi
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1 col-span-2">
                  <label htmlFor="create-lead-university" className="text-xs text-neutral-500 dark:text-neutral-400 uppercase">Universitet</label>
                  <Select value={universityId || undefined} onValueChange={setUniversityId}>
                    <SelectTrigger id="create-lead-university" className="bg-neutral-50 dark:bg-neutral-950 border-border w-full">
                      <SelectValue placeholder="Universitetni tanlang" />
                    </SelectTrigger>
                    <SelectContent className="z-[70]">
                      {universities.map((u) => (
                        <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="create-lead-faculty" className="text-xs text-neutral-500 dark:text-neutral-400 uppercase">Fakultet</label>
                  <Select
                    value={facultyId || undefined}
                    onValueChange={(value) => {
                      setFacultyId(value)
                      // Tanlangan dastur boshqa fakultetniki bo'lib qolsa, server lidni rad etadi
                      setProgramId('')
                    }}
                    disabled={!universityId}
                  >
                    <SelectTrigger id="create-lead-faculty" className="bg-neutral-50 dark:bg-neutral-950 border-border w-full">
                      <SelectValue placeholder="Fakultet" />
                    </SelectTrigger>
                    <SelectContent className="z-[70]">
                      {faculties.map((f) => (
                        <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="create-lead-degree" className="text-xs text-neutral-500 dark:text-neutral-400 uppercase">Daraja</label>
                  <Select
                    value={programDegree || undefined}
                    onValueChange={(value) => {
                      setProgramDegree(value)
                      setProgramId('')
                    }}
                    disabled={!universityId}
                  >
                    <SelectTrigger id="create-lead-degree" className="bg-neutral-50 dark:bg-neutral-950 border-border w-full">
                      <SelectValue placeholder="Daraja" />
                    </SelectTrigger>
                    <SelectContent className="z-[70]">
                      {programDegreeOptions.map((option) => (
                        <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1 col-span-2">
                  <label htmlFor="create-lead-program" className="text-xs text-neutral-500 dark:text-neutral-400 uppercase">Dastur</label>
                  <Select
                    value={programId || undefined}
                    onValueChange={setProgramId}
                    disabled={!universityId || programsByDegree.length === 0}
                  >
                    <SelectTrigger id="create-lead-program" className="bg-neutral-50 dark:bg-neutral-950 border-border w-full">
                      <SelectValue placeholder="Dastur" />
                    </SelectTrigger>
                    <SelectContent className="z-[70]">
                      {programsByDegree.map((program) => (
                        <SelectItem key={program.id} value={program.id}>{program.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
          ) : null}
          {!isStagePreset && canCreateStage ? (
            <div className="space-y-2 rounded-2xl border border-border/60 bg-neutral-200/20 dark:bg-neutral-800/20 p-4">
              <label htmlFor="create-lead-new-stage" className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase">Yangi bosqich qo'shish</label>
              <div className="flex gap-2">
                <Input
                  id="create-lead-new-stage"
                  value={newStageName}
                  onChange={(e) => setNewStageName(e.target.value)}
                  placeholder="Masalan: Qiziqmoqda"
                  className="bg-neutral-50 dark:bg-neutral-950 border-border"
                />
                <Button type="button" variant="outline" className="rounded-xl" onClick={handleCreateStage} disabled={isCreatingStage}>
                  {isCreatingStage ? <Loader2 className="w-4 h-4 animate-spin" /> : "Qo'shish"}
                </Button>
              </div>
            </div>
          ) : null}

          {customFields.length > 0 && (
            <div className="space-y-3 rounded-2xl border border-border/60 bg-neutral-50/80 dark:bg-neutral-900/60 p-4 shadow-sm">
              <p className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase">Qo'shimcha maydonlar</p>
              <div className={customFieldGridClassName}>
                {customFields.map((field, index) => {
                  const isSelectField = isSingleSelectCustomField(field)
                  const shouldSpanFull =
                    (compactSelectCount === 2 && index >= 2) ||
                    (compactSelectCount === 3 && index >= 3)
                  const spanClassName = compactSelectCount === 3 ? 'space-y-1 lg:col-span-3' : 'space-y-1 sm:col-span-2'
                  return (
                  <div key={field.id} className={shouldSpanFull ? spanClassName : 'space-y-1'}>
                    {!isSelectField ? (
                      <label htmlFor={`create-lead-field-${field.id}`} className="text-xs text-neutral-500 dark:text-neutral-400">
                        {field.label}
                        {field.required ? <span className="ml-1 text-destructive">*</span> : null}
                      </label>
                    ) : null}
                    <CustomFieldValueInput
                      id={`create-lead-field-${field.id}`}
                      field={field}
                      value={customFieldValues[field.id]}
                      disabled={isSaving}
                      placeholder={`${field.label}${field.required ? ' *' : ''}`}
                      onChange={(value) =>
                        setCustomFieldValues((prev) => ({
                          ...prev,
                          [field.id]: value,
                        }))
                      }
                    />
                  </div>
                  )
                })}
              </div>
            </div>
          )}

          </div>

          <div className="flex shrink-0 gap-3 border-t border-border/60 bg-neutral-50/85 dark:bg-neutral-900/65 p-6">
            <Button variant="outline" type="button" className="flex-1 rounded-xl border-border hover:bg-neutral-200 dark:hover:bg-neutral-800" onClick={() => void attemptClose()}>Bekor qilish</Button>
            <Button className="flex-1 rounded-xl" type="submit" disabled={isSaving}>
              {isSaving ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
              Saqlash
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
