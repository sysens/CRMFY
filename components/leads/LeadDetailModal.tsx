'use client'

import React, { useEffect, useState } from 'react'
import { 
  X, 
  Trash2, 
  CheckCircle2, 
  Zap,
  Loader2,
  MessageSquare,
  Plus
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useConfirmDialog } from '@/components/ui/confirm-dialog'
import { Input } from '@/components/ui/input'
import { MemberPicker } from '@/components/ui/MemberPicker'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { CustomFieldValueInput } from '@/components/custom-fields/CustomFieldValueInput'
import { toast } from 'sonner'
import { api, ApiError } from '@/lib/client/api'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import type { CustomFieldDefinition } from '@/lib/types/inbox'
import type { CustomFieldFormValue, FrontendCustomFieldEntry } from '@/lib/client/custom-fields'
import {
  buildCustomFieldPayload,
  getMissingRequiredCustomFields,
  parseCustomFieldFormValues,
} from '@/lib/client/custom-fields'
import {
  fetchServiceTypes,
  fetchUniversitiesForPreference,
  fetchUniversityDetails,
  type ServiceTypeOption,
  type UniversityOption,
  type UniversityDetails,
} from '@/lib/client/entity-preferences'
import { deriveProgramDegreeOptions } from '@/lib/program-degrees'

interface LeadDetailModalProps {
  leadId: string
  onClose: () => void
  onUpdated: () => void
}

interface LeadNote {
  id: string
  body: string
  createdAt: string
  author?: { name: string | null }
}

interface LeadSource {
  name: string
  slug?: string | null
}

type ChannelProvider = 'telegram' | 'whatsapp' | 'instagram' | 'facebook' | 'tiktok'

interface LeadIdentity {
  provider: ChannelProvider
  username: string | null
  externalId: string
}

interface LeadContact {
  identities: LeadIdentity[]
}

interface PipelineStage {
  id: string
  name: string
}

interface Pipeline {
  id: string
  name: string
  stages?: PipelineStage[]
}

interface LeadStageOption {
  id: string
  name: string
  color: string
}

interface Lead {
  id: string
  title?: string
  firstName?: string | null
  lastName?: string | null
  name?: string
  phone?: string
  email?: string
  status: string
  serviceTypeId?: string | null
  universityId?: string | null
  facultyId?: string | null
  programId?: string | null
  serviceType?: { id: string; key: string; name: string } | null
  university?: { id: string; name: string } | null
  faculty?: { id: string; name: string } | null
  program?: { id: string; name: string; degree?: string } | null
  owner?: { id: string; name: string | null; email: string | null } | null
  leadSource?: LeadSource
  contact?: LeadContact | null
  notes?: LeadNote[]
  customFields?: FrontendCustomFieldEntry[]
}

const CHANNEL_PROVIDER_LABELS: Record<ChannelProvider, string> = {
  telegram: 'Telegram',
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  facebook: 'Facebook',
  tiktok: 'TikTok',
}

function resolveSourceProvider(slug: string | null | undefined): ChannelProvider | null {
  switch (slug?.toLowerCase()) {
    case 'telegram':
      return 'telegram'
    case 'whatsapp':
      return 'whatsapp'
    case 'instagram':
      return 'instagram'
    case 'facebook':
      return 'facebook'
    case 'tiktok':
      return 'tiktok'
    default:
      return null
  }
}

function formatIdentityValue(provider: ChannelProvider, value: string): string {
  const trimmedValue = value.trim()
  if (!trimmedValue) return ''

  if (provider === 'telegram' || provider === 'instagram' || provider === 'tiktok') {
    return trimmedValue.startsWith('@') ? trimmedValue : `@${trimmedValue}`
  }

  return trimmedValue
}

export const LeadDetailModal = ({ leadId, onClose, onUpdated }: LeadDetailModalProps) => {
  const { confirmAsync } = useConfirmDialog()
  const [lead, setLead] = useState<Lead | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [isConverting, setIsConverting] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [pipelines, setPipelines] = useState<Pipeline[]>([])
  const [leadStages, setLeadStages] = useState<LeadStageOption[]>([])
  const [canDeleteLead, setCanDeleteLead] = useState(false)
  const [selectedPipelineId, setSelectedPipelineId] = useState('')
  const [selectedStageId, setSelectedStageId] = useState('')
  const [selectedDealOwnerId, setSelectedDealOwnerId] = useState('')
  const [newNote, setNewNote] = useState('')
  const [customFieldDefinitions, setCustomFieldDefinitions] = useState<CustomFieldDefinition[]>([])
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, CustomFieldFormValue>>({})
  const [serviceTypes, setServiceTypes] = useState<ServiceTypeOption[]>([])
  const [serviceTypeId, setServiceTypeId] = useState('')
  const [universities, setUniversities] = useState<UniversityOption[]>([])
  const [selectedUniversityDetails, setSelectedUniversityDetails] = useState<UniversityDetails | null>(null)
  const [universityId, setUniversityId] = useState('')
  const [facultyId, setFacultyId] = useState('')
  const [programDegree, setProgramDegree] = useState('')
  const [programId, setProgramId] = useState('')
  const selectedServiceType = serviceTypes.find((serviceType) => serviceType.id === serviceTypeId) ?? null
  const selectedServiceTypeKey = selectedServiceType?.key ?? 'general'
  const isUniversityServiceType = selectedServiceTypeKey === 'university'
  const faculties = selectedUniversityDetails?.faculties ?? []
  const programs = React.useMemo(() => selectedUniversityDetails?.programs ?? [], [selectedUniversityDetails])
  const programDegreeOptions = React.useMemo(() => deriveProgramDegreeOptions(programs), [programs])
  const programsByDegree = programs.filter((program) => {
    const matchesDegree = programDegree ? program.degree === programDegree : true
    const matchesFaculty = facultyId ? program.facultyId === facultyId : true
    return matchesDegree && matchesFaculty
  })
  const leadDisplayName =
    [lead?.firstName, lead?.lastName].filter(Boolean).join(' ').trim() ||
    lead?.name ||
    lead?.title ||
    'Nomsiz lid'
  const ownerLabel = lead?.owner?.name || lead?.owner?.email || null
  const sourceProvider = resolveSourceProvider(lead?.leadSource?.slug)
  const leadIdentities = lead?.contact?.identities ?? []
  const sourceIdentity =
    (sourceProvider
      ? leadIdentities.find(
          (identity) => identity.provider === sourceProvider && Boolean(identity.username?.trim() || identity.externalId.trim())
        )
      : undefined) ??
    leadIdentities.find((identity) => Boolean(identity.username?.trim() || identity.externalId.trim())) ??
    null
  const usernameProvider = sourceIdentity?.provider ?? sourceProvider
  const usernameLabel = usernameProvider ? `${CHANNEL_PROVIDER_LABELS[usernameProvider]} username` : 'Username'
  const usernameValue = sourceIdentity
    ? formatIdentityValue(sourceIdentity.provider, sourceIdentity.username?.trim() || sourceIdentity.externalId)
    : ''

  const applyLeadSnapshot = React.useCallback((leadData: Lead) => {
    const trimmedFirstName = leadData.firstName?.trim() || ''
    const trimmedLastName = leadData.lastName?.trim() || ''

    if (!trimmedFirstName && !trimmedLastName && leadData.name?.trim()) {
      const [derivedFirstName, ...rest] = leadData.name.trim().split(/\s+/)
      leadData = {
        ...leadData,
        firstName: derivedFirstName || '',
        lastName: rest.join(' ') || '',
      }
    }

    setLead(leadData)
    setCustomFieldValues(parseCustomFieldFormValues(leadData.customFields))
    setServiceTypeId(leadData.serviceTypeId || '')
    setUniversityId(leadData.universityId || '')
    setFacultyId(leadData.facultyId || '')
    setProgramId(leadData.programId || '')
    setProgramDegree(leadData.program?.degree || '')
  }, [])

  const fetchLead = React.useCallback(async () => {
    setIsLoading(true)
    try {
      const res = await fetch(`/api/leads/${leadId}`)
      if (!res.ok) throw new Error('Not found')
      const data = await res.json()
      const leadData = (data?.lead ?? data) as Lead
      applyLeadSnapshot(leadData)
    } catch {
      toast.error('Lid maʼlumotlarini yuklab boʻlmadi')
      onClose()
    } finally {
      setIsLoading(false)
    }
  }, [applyLeadSnapshot, leadId, onClose])

  const fetchPipelines = React.useCallback(async () => {
    try {
      const res = await fetch('/api/pipelines')
      const data = await res.json()
      setPipelines(data.pipelines || [])
      if (data.pipelines?.length > 0) {
        setSelectedPipelineId(data.pipelines[0].id)
        if (data.pipelines[0].stages?.length > 0) {
          setSelectedStageId(data.pipelines[0].stages[0].id)
        }
        setSelectedDealOwnerId('')
      }
    } catch {
      setPipelines([])
    }
  }, [])

  const fetchLeadStages = React.useCallback(async () => {
    try {
      const data = await api.request<{ stages?: LeadStageOption[] }>('/api/leads/stages')
      setLeadStages(Array.isArray(data.stages) ? data.stages : [])
    } catch (error) {
      if (!(error instanceof ApiError)) {
        toast.error("Lid bosqichlarini yuklab bo'lmadi")
      }
      setLeadStages([])
    }
  }, [])

  const fetchPermissions = React.useCallback(async () => {
    try {
      const res = await fetch('/api/me/permissions', { credentials: 'include', cache: 'no-store' })
      if (!res.ok) return
      const data = await res.json().catch(() => ({ permissions: {} }))
      setCanDeleteLead(Boolean(data.permissions?.leads?.delete))
    } catch {
      setCanDeleteLead(false)
    }
  }, [])

  useEffect(() => {
    void fetchLead()
    void fetchPipelines()
    void fetchLeadStages()
    void fetchPermissions()
    void fetchServiceTypes()
      .then((types) => {
        setServiceTypes(types)
        if (types.length === 0) {
          setServiceTypeId('')
          return
        }
        const general = types.find((serviceType) => serviceType.key === 'general')
        setServiceTypeId((current) => {
          if (current && types.some((serviceType) => serviceType.id === current)) return current
          return general?.id || types[0].id
        })
      })
      .catch(() => setServiceTypes([]))
  }, [fetchLead, fetchLeadStages, fetchPermissions, fetchPipelines, leadId])

  const fetchCustomFieldDefinitions = async (serviceTypeKey: string) => {
    try {
      const data = await api.request<{ definitions?: CustomFieldDefinition[] }>(
        `/api/custom-fields/definitions?entityType=lead&serviceTypeKey=${encodeURIComponent(serviceTypeKey)}`
      )
      setCustomFieldDefinitions(data.definitions || [])
    } catch {
      setCustomFieldDefinitions([])
    }
  }

  useEffect(() => {
    if (!serviceTypeId) return
    void fetchCustomFieldDefinitions(selectedServiceTypeKey)
  }, [selectedServiceTypeKey, serviceTypeId])

  useEffect(() => {
    if (!isUniversityServiceType) {
      setUniversities([])
      setSelectedUniversityDetails(null)
      setUniversityId('')
      setFacultyId('')
      setProgramDegree('')
      setProgramId('')
      return
    }

    void fetchUniversitiesForPreference()
      .then((items) => setUniversities(items))
      .catch(() => setUniversities([]))
  }, [isUniversityServiceType])

  useEffect(() => {
    if (!isUniversityServiceType || !universityId) {
      setSelectedUniversityDetails(null)
      return
    }

    void fetchUniversityDetails(universityId)
      .then((details) => setSelectedUniversityDetails(details))
      .catch(() => setSelectedUniversityDetails(null))
  }, [isUniversityServiceType, universityId])

  useEffect(() => {
    if (!selectedUniversityDetails || !programId) return
    const selectedProgram = selectedUniversityDetails.programs.find((program) => program.id === programId)
    if (selectedProgram?.degree) {
      setProgramDegree((current) => current || selectedProgram.degree || '')
    }
  }, [programId, selectedUniversityDetails])

  const handleSaveLead = async (options?: { silent?: boolean }) => {
    if (!lead) return null

    const missingRequiredFields = getMissingRequiredCustomFields(customFieldDefinitions, customFieldValues)
    if (missingRequiredFields.length > 0) {
      toast.error(`Majburiy maydonlar to'ldirilmagan: ${missingRequiredFields.join(', ')}`)
      return null
    }

    setIsSaving(true)
    try {
      const updated = await api.request<Lead>(`/api/leads/${leadId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: lead.title || '',
          firstName: lead.firstName || null,
          lastName: lead.lastName || null,
          name: [lead.firstName?.trim(), lead.lastName?.trim()].filter(Boolean).join(' ') || lead.name || '',
          phone: lead.phone || '',
          email: lead.email || null,
          status: lead.status,
          serviceTypeId: serviceTypeId || null,
          universityId: isUniversityServiceType ? universityId || null : null,
          facultyId: isUniversityServiceType ? facultyId || null : null,
          programId: isUniversityServiceType ? programId || null : null,
          customFields: buildCustomFieldPayload(customFieldValues),
        }),
      })
      applyLeadSnapshot(updated)
      onUpdated()
      if (!options?.silent) {
        toast.success("Ma'lumotlar saqlandi")
      }
      return updated
    } catch {
      toast.error('Xatolik yuz berdi')
      return null
    } finally {
      setIsSaving(false)
    }
  }

  const handleConvert = async () => {
    if (!selectedPipelineId || !selectedStageId) return

    const savedLead = await handleSaveLead({ silent: true })
    if (!savedLead) return

    setIsConverting(true)
    try {
      await api.request(`/api/leads/${leadId}/convert`, {
        method: 'POST',
        body: JSON.stringify({
          pipelineId: selectedPipelineId,
          stageId: selectedStageId,
          ownerId: selectedDealOwnerId || null,
        })
      })
      toast.success('Lid muvaffaqiyatli bitimga aylantirildi')
      onUpdated()
      onClose()
    } catch {
      toast.error('Konvertatsiya qilishda xatolik')
    } finally {
      setIsConverting(false)
    }
  }

  const handleAddNote = async () => {
    if (!newNote.trim()) return
    try {
      await api.request(`/api/leads/${leadId}/notes`, {
        method: 'POST',
        body: JSON.stringify({ body: newNote })
      })
      setNewNote('')
      fetchLead()
      toast.success('Eslatma qoʻshildi')
    } catch {
      toast.error('Eslatma qoʻshishda xatolik')
    }
  }

  const handleDeleteLead = async () => {
    if (!lead || isDeleting) return
    const confirmed = await confirmAsync({
      title: "Lidni o'chirish",
      message: `"${lead.title || lead.name || 'Lid'}" lidini o'chirmoqchimisiz?`,
      confirmLabel: "O'chirish",
      cancelLabel: "Bekor qilish",
      variant: "destructive",
    })
    if (!confirmed) return

    setIsDeleting(true)
    try {
      const res = await fetchWithCsrf(`/api/leads/${lead.id}`, { method: 'DELETE' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(typeof data.error === 'string' ? data.error : "Lidni o'chirib bo'lmadi")
      }
      toast.success("Lid o'chirildi")
      onUpdated()
      onClose()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Lidni o'chirishda xatolik")
    } finally {
      setIsDeleting(false)
    }
  }

  if (isLoading) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/70 backdrop-blur-sm">
        <div className="rounded-2xl border border-border/70 bg-card p-8 shadow-xl">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      </div>
    )
  }

  return (
    <Sheet open onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <SheetContent
        side="right"
        showCloseButton={false}
        className="w-full max-w-2xl border-l border-border/70 bg-background p-0 shadow-xl sm:max-w-2xl"
      >
        <SheetTitle className="sr-only">{lead?.title || leadDisplayName}</SheetTitle>
        <SheetDescription className="sr-only">
          Lid tafsilotlari, holati, maxsus maydonlari va eslatmalarini boshqarish paneli.
        </SheetDescription>
        <div className="flex h-[72px] shrink-0 items-center justify-between border-b border-border/60 bg-card/95 px-6">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-primary/10 p-2 text-primary">
              <Zap size={20} />
            </div>
            <div>
              <h2 className="font-bold text-foreground uppercase tracking-tight line-clamp-1">
                {lead?.title || leadDisplayName}
              </h2>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground font-medium">
                <span>Lid ID: {lead?.id}</span>
                {ownerLabel ? <span>Mas'ul: {ownerLabel}</span> : null}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {canDeleteLead && (
              <Button
                variant="destructive"
                size="sm"
                onClick={handleDeleteLead}
                disabled={isDeleting}
                className="gap-2"
              >
                {isDeleting ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                O'chirish
              </Button>
            )}
            <Button variant="ghost" size="icon" onClick={onClose} className="rounded-full hover:bg-muted">
              <X size={20} />
            </Button>
          </div>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto bg-[radial-gradient(circle_at_top,hsl(var(--primary)/0.04),transparent_28%)] p-6">
          <div className="grid grid-cols-1 gap-6">
            <div className="space-y-4 rounded-2xl border border-border/70 bg-card/95 p-5 shadow-sm">
              <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-widest border-b border-border/50 pb-2">Asosiy maʼlumotlar</h3>
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-muted-foreground uppercase">Ism</label>
                    <Input 
                      value={lead?.firstName || ''} 
                      onChange={(e) => lead && setLead({...lead, firstName: e.target.value})}
                      className="h-9 text-sm focus-visible:ring-primary bg-background border-border"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-muted-foreground uppercase">Familya</label>
                    <Input 
                      value={lead?.lastName || ''} 
                      onChange={(e) => lead && setLead({...lead, lastName: e.target.value})}
                      className="h-9 text-sm focus-visible:ring-primary bg-background border-border"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-muted-foreground uppercase">Telefon</label>
                    <Input 
                      value={lead?.phone || ''} 
                      onChange={(e) => lead && setLead({...lead, phone: e.target.value})}
                      className="h-9 text-sm focus-visible:ring-primary bg-background border-border"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-muted-foreground uppercase">{usernameLabel}</label>
                    <Input
                      value={usernameValue}
                      disabled
                      readOnly
                      placeholder="Username mavjud emas"
                      className="h-9 text-sm bg-background border-border disabled:cursor-not-allowed disabled:opacity-100 disabled:text-muted-foreground"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-4 rounded-2xl border border-border/70 bg-card/95 p-5 shadow-sm">
              <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-widest border-b border-border/50 pb-2">Holat va Manba</h3>
              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-3">
                  <div className="min-w-0 space-y-1">
                    <label className="text-[10px] font-bold text-muted-foreground uppercase">Holati</label>
                    <Select 
                      value={lead?.status} 
                      onValueChange={(val) => lead && setLead({ ...lead, status: val })}
                    >
                      <SelectTrigger className="h-9 text-sm bg-background border-border">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {leadStages.map((stage) => (
                          <SelectItem key={stage.id} value={stage.id}>
                            {stage.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="min-w-0 space-y-1">
                    <label className="text-[10px] font-bold text-muted-foreground uppercase">Xizmat yo'nalishi</label>
                    <Select
                      value={serviceTypeId || undefined}
                      onValueChange={(value) => {
                        setServiceTypeId(value)
                        setCustomFieldValues({})
                        setUniversityId('')
                        setFacultyId('')
                        setProgramDegree('')
                        setProgramId('')
                      }}
                    >
                      <SelectTrigger className="h-9 text-sm bg-background border-border">
                        <SelectValue placeholder="Yo'nalishni tanlang" />
                      </SelectTrigger>
                      <SelectContent>
                        {serviceTypes.map((serviceType) => (
                          <SelectItem key={serviceType.id} value={serviceType.id}>
                            {serviceType.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="min-w-0 space-y-1">
                    <label className="text-[10px] font-bold text-muted-foreground uppercase">Manba</label>
                    <Input
                      value={lead?.leadSource?.name || 'Nomaʼlum'}
                      disabled
                      readOnly
                      className="h-9 text-sm bg-background border-border disabled:cursor-not-allowed disabled:opacity-100 disabled:text-muted-foreground"
                    />
                  </div>
                </div>

                {isUniversityServiceType ? (
                  <div className="grid grid-cols-1 gap-3 rounded-xl border border-border/60 bg-muted/20 p-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-muted-foreground uppercase">Universitet</label>
                      <Select
                        value={universityId || undefined}
                        onValueChange={(value) => {
                          setUniversityId(value)
                          setFacultyId('')
                          setProgramDegree('')
                          setProgramId('')
                        }}
                      >
                        <SelectTrigger className="h-9 text-sm bg-background border-border">
                          <SelectValue placeholder="Universitetni tanlang" />
                        </SelectTrigger>
                        <SelectContent>
                          {universities.map((university) => (
                            <SelectItem key={university.id} value={university.id}>
                              {university.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-muted-foreground uppercase">Fakultet</label>
                      <Select
                        value={facultyId || undefined}
                        onValueChange={(value) => {
                          setFacultyId(value)
                          setProgramId('')
                        }}
                        disabled={!universityId}
                      >
                        <SelectTrigger className="h-9 text-sm bg-background border-border">
                          <SelectValue placeholder="Fakultet" />
                        </SelectTrigger>
                        <SelectContent>
                          {faculties.map((faculty) => (
                            <SelectItem key={faculty.id} value={faculty.id}>
                              {faculty.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-muted-foreground uppercase">Daraja</label>
                      <Select
                        value={programDegree || undefined}
                        onValueChange={(value) => {
                          setProgramDegree(value)
                          setProgramId('')
                        }}
                        disabled={!universityId}
                      >
                        <SelectTrigger className="h-9 text-sm bg-background border-border">
                          <SelectValue placeholder="Daraja" />
                        </SelectTrigger>
                        <SelectContent>
                          {programDegreeOptions.map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                              {option.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-muted-foreground uppercase">Dastur</label>
                      <Select
                        value={programId || undefined}
                        onValueChange={(value) => {
                          setProgramId(value)
                        }}
                        disabled={!universityId || programsByDegree.length === 0}
                      >
                        <SelectTrigger className="h-9 text-sm bg-background border-border">
                          <SelectValue placeholder="Dastur" />
                        </SelectTrigger>
                        <SelectContent>
                          {programsByDegree.map((program) => (
                            <SelectItem key={program.id} value={program.id}>
                              {program.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </div>

          {customFieldDefinitions.length > 0 && (
            <div className="space-y-4 rounded-2xl border border-border/70 bg-card/95 p-5 shadow-sm">
              <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-widest border-b border-border/50 pb-2">
                Qo'shimcha maydonlar
              </h3>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {customFieldDefinitions.map((field) => (
                  <div key={field.id} className="space-y-1">
                    <label className="text-[10px] font-bold text-muted-foreground uppercase">
                      {field.label}
                      {field.required ? <span className="ml-1 text-destructive">*</span> : null}
                    </label>
                    <CustomFieldValueInput
                      field={field}
                      value={customFieldValues[field.id]}
                      disabled={isSaving}
                      onChange={(value) =>
                        setCustomFieldValues((prev) => ({
                          ...prev,
                          [field.id]: value,
                        }))
                      }
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-4 rounded-2xl border border-border/70 bg-card/95 p-5 shadow-sm">
            <div className="flex items-center gap-2">
              <Zap size={18} className="text-primary" />
              <h3 className="text-sm font-bold uppercase tracking-wide">Bitimga o'tkazish</h3>
            </div>
            <p className="text-sm text-muted-foreground">
              Zarur bo'lsa lidni bitimga o'tkazing. Tizim kontakt yaratadi va tanlangan voronka bosqichiga bitim qo'shadi.
            </p>
            
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-muted-foreground uppercase">Voronka</label>
                <Select value={selectedPipelineId} onValueChange={(val) => {
                  setSelectedPipelineId(val)
                  const pipe = pipelines.find(p => p.id === val)
                  if (pipe?.stages && pipe.stages.length > 0) setSelectedStageId(pipe.stages[0].id)
                }}>
                  <SelectTrigger className="h-9 text-sm bg-background border-border">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {pipelines.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-muted-foreground uppercase">Mas'ul sotuvchi</label>
                <MemberPicker
                  value={selectedDealOwnerId ? { id: selectedDealOwnerId, name: null } : null}
                  onChange={(member) => setSelectedDealOwnerId(member?.id || '')}
                  placeholder="Bo'sh qoldirilsa joriy foydalanuvchi tanlanadi"
                  roleNames={['Sotuvchi']}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-muted-foreground uppercase">Bosqich</label>
                <Select value={selectedStageId} onValueChange={setSelectedStageId}>
                  <SelectTrigger className="h-9 text-sm bg-background border-border">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {pipelines.find(p => p.id === selectedPipelineId)?.stages?.map((s: PipelineStage) => (
                      <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          <div className="bg-card rounded-xl border border-border shadow-sm overflow-hidden">
            <div className="p-4 border-b border-border bg-muted/50 flex items-center gap-2">
              <MessageSquare size={16} className="text-muted-foreground" />
              <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-widest">Eslatmalar</h3>
            </div>
            <div className="p-4 space-y-4">
              <div className="flex gap-2">
                <Textarea 
                  placeholder="Yangi eslatma yozing..." 
                  className="min-h-[80px] text-sm resize-none bg-background border-border"
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                />
                <Button className="shrink-0 h-auto bg-primary text-primary-foreground" onClick={handleAddNote}>
                  <Plus size={20} />
                </Button>
              </div>
              <div className="space-y-3">
                {lead?.notes?.map((note: LeadNote) => (
                  <div key={note.id} className="p-3 bg-muted/30 rounded-lg border border-border text-sm">
                    <p className="text-foreground whitespace-pre-wrap">{note.body}</p>
                    <div className="mt-2 flex items-center justify-between text-[10px] text-muted-foreground italic">
                      <span>{note.author?.name || 'Tizim'}</span>
                      <span>{new Date(note.createdAt).toLocaleString()}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="shrink-0 border-t border-border bg-background/95 px-6 py-4 backdrop-blur">
          <div className="flex items-center justify-between gap-4">
            <p className="text-xs text-muted-foreground">
              O'zgarishlarni saqlang yoki shu lidni bitimga o'tkazing.
            </p>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                onClick={() => void handleSaveLead()}
                disabled={isSaving || isConverting}
                className="min-w-28"
              >
                {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Saqlash
              </Button>
              <Button
                onClick={handleConvert}
                disabled={isSaving || isConverting || !selectedPipelineId || !selectedStageId || lead?.status === 'CONVERTED'}
                className="min-w-40"
              >
                {isConverting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 size={16} className="mr-2" />}
                Bitimga o'tkazish
              </Button>
            </div>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}
