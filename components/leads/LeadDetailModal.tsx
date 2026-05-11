'use client'

import React, { useEffect, useState } from 'react'
import { 
  X, 
  CheckCircle2, 
  Zap,
  Loader2,
  MessageSquare,
  Plus,
  FileText,
  ListTodo
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { MemberPicker } from '@/components/ui/MemberPicker'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SaveToggle } from '@/components/ui/save-toggle'
import { TimedUndoAction } from '@/components/ui/shimmer-button'
import { StackingTabs } from '@/components/ui/stacking-tabs'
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
type LeadDetailTab = 'info' | 'notes' | 'tasks'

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
  const [lead, setLead] = useState<Lead | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [isConverting, setIsConverting] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [pipelines, setPipelines] = useState<Pipeline[]>([])
  const [leadStages, setLeadStages] = useState<LeadStageOption[]>([])
  const [canDeleteLead, setCanDeleteLead] = useState(false)
  const [webformPayload, setWebformPayload] = useState<Record<string, unknown> | null>(null)
  const [selectedPipelineId, setSelectedPipelineId] = useState('')
  const [selectedStageId, setSelectedStageId] = useState('')
  const [selectedDealOwnerId, setSelectedDealOwnerId] = useState('')
  const [newNote, setNewNote] = useState('')
  const [mentionMember, setMentionMember] = useState<{ id: string; name: string | null } | null>(null)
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
  const [activeTab, setActiveTab] = useState<LeadDetailTab>('info')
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

      // Webform submission payload'ni timeline event'lardan yuklaymiz
      try {
        const tlRes = await fetch(`/api/leads/${leadId}/timeline?limit=50`)
        if (tlRes.ok) {
          const tlData = await tlRes.json()
          const events: Array<{ type: string; payloadJson: Record<string, unknown> }> = tlData.events ?? tlData ?? []
          const webformEvent = events.find(
            (e) => e.type === 'webform_webhook_submission' || e.type === 'webform_submission'
          )
          if (webformEvent?.payloadJson?.payload && typeof webformEvent.payloadJson.payload === 'object') {
            setWebformPayload(webformEvent.payloadJson.payload as Record<string, unknown>)
          }
        }
      } catch {
        // Timeline yuklanmasa ham modal ishlayveradi
      }
    } catch {
      toast.error('Lid maʼlumotlarini yuklab boʻlmadi')
      onClose()
    } finally {
      setIsLoading(false)
    }
  }, [applyLeadSnapshot, leadId, onClose])

  const fetchPipelines = React.useCallback(async () => {
    try {
      const res = await fetch('/api/pipelines?purpose=deals')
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

  const handleMentionMember = (member: { id: string; name: string | null } | null) => {
    setMentionMember(null)
    if (!member) return

    const label = member.name?.trim() || 'Xodim'
    setNewNote((current) => {
      const separator = current.length > 0 && !current.endsWith(' ') ? ' ' : ''
      return `${current}${separator}@[${label}](${member.id}) `
    })
  }

  const handleDeleteLead = async () => {
    if (!lead || isDeleting) return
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
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/60 backdrop-blur-sm">
        <div className="rounded-2xl border border-neutral-200/70 bg-neutral-50/85 p-8 shadow-xl backdrop-blur-xl dark:border-neutral-800/70 dark:bg-neutral-950/85">
          <Loader2 className="w-8 h-8 animate-spin text-neutral-900 dark:text-neutral-100" />
        </div>
      </div>
    )
  }

  return (
    <Dialog open onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="flex h-[92vh] max-h-[92vh] w-[calc(100%_-_1.25rem)] max-w-6xl flex-col gap-0 overflow-hidden rounded-2xl border-neutral-200/70 bg-neutral-50/88 p-0 shadow-2xl backdrop-blur-2xl dark:border-neutral-800/70 dark:bg-neutral-950/88 sm:max-w-6xl"
      >
        <DialogTitle className="sr-only">{lead?.title || leadDisplayName}</DialogTitle>
        <DialogDescription className="sr-only">
          Lid tafsilotlari, holati, maxsus maydonlari va eslatmalarini boshqarish paneli.
        </DialogDescription>
        <div className="flex min-h-[76px] shrink-0 items-center justify-between border-b border-neutral-200/70 bg-neutral-100/80 px-6 backdrop-blur-xl dark:border-neutral-800/70 dark:bg-neutral-900/80">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-neutral-200 p-2 text-orange-500 dark:bg-neutral-800">
              <Zap size={20} />
            </div>
            <div>
              <h2 className="line-clamp-1 font-bold uppercase tracking-tight text-neutral-950 dark:text-neutral-50">
                {lead?.title || leadDisplayName}
              </h2>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                <span>Lid ID: {lead?.id}</span>
                {ownerLabel ? <span>Mas'ul: {ownerLabel}</span> : null}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {canDeleteLead && (
              <TimedUndoAction
                className="h-10"
                deleteLabel="Lidni o'chirish"
                disabled={isDeleting}
                onConfirm={handleDeleteLead}
                undoLabel="Bekor qilish"
              />
            )}
            <Button variant="ghost" size="icon" onClick={onClose} className="rounded-full text-neutral-500 hover:bg-neutral-200 dark:hover:bg-neutral-800">
              <X size={20} />
            </Button>
          </div>
        </div>

        <div className="shrink-0 border-b border-neutral-200/70 bg-neutral-50/65 px-6 py-4 backdrop-blur-xl dark:border-neutral-800/70 dark:bg-neutral-950/65">
          <StackingTabs<LeadDetailTab>
            activeValue={activeTab}
            items={[
              { value: 'info', label: "Ma'lumotlar", icon: <FileText size={15} /> },
              { value: 'notes', label: 'Eslatmalar', icon: <MessageSquare size={15} /> },
              { value: 'tasks', label: 'Vazifalar', icon: <ListTodo size={15} /> },
            ]}
            onValueChange={setActiveTab}
          />
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto bg-neutral-50/35 p-5 dark:bg-neutral-950/35">
          {activeTab === 'info' ? (
            <>
          <div className="grid grid-cols-1 gap-6">
            <div className="space-y-4 rounded-2xl border border-border/70 bg-neutral-50/85 dark:bg-neutral-900/65 p-5 shadow-sm">
              <h3 className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase tracking-widest border-b border-border/50 pb-2">Asosiy maʼlumotlar</h3>
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">Ism</label>
                    <Input 
                      value={lead?.firstName || ''} 
                      onChange={(e) => lead && setLead({...lead, firstName: e.target.value})}
                      className="h-9 text-sm focus-visible:ring-orange-500 bg-neutral-50 dark:bg-neutral-950 border-border"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">Familya</label>
                    <Input 
                      value={lead?.lastName || ''} 
                      onChange={(e) => lead && setLead({...lead, lastName: e.target.value})}
                      className="h-9 text-sm focus-visible:ring-orange-500 bg-neutral-50 dark:bg-neutral-950 border-border"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">Telefon</label>
                    <Input 
                      value={lead?.phone || ''} 
                      onChange={(e) => lead && setLead({...lead, phone: e.target.value})}
                      className="h-9 text-sm focus-visible:ring-orange-500 bg-neutral-50 dark:bg-neutral-950 border-border"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">{usernameLabel}</label>
                    <Input
                      value={usernameValue}
                      disabled
                      readOnly
                      placeholder="Username mavjud emas"
                      className="h-9 text-sm bg-neutral-50 dark:bg-neutral-950 border-border disabled:cursor-not-allowed disabled:opacity-100 disabled:text-neutral-500 dark:text-neutral-400"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-4 rounded-2xl border border-border/70 bg-neutral-50/85 dark:bg-neutral-900/65 p-5 shadow-sm">
              <h3 className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase tracking-widest border-b border-border/50 pb-2">Holat va Manba</h3>
              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-3">
                  <div className="min-w-0 space-y-1">
                    <label className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">Holati</label>
                    <Select 
                      value={lead?.status} 
                      onValueChange={(val) => lead && setLead({ ...lead, status: val })}
                    >
                      <SelectTrigger className="h-9 text-sm bg-neutral-50 dark:bg-neutral-950 border-border">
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
                    <label className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">Xizmat yo'nalishi</label>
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
                      <SelectTrigger className="h-9 text-sm bg-neutral-50 dark:bg-neutral-950 border-border">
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
                    <label className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">Manba</label>
                    <Input
                      value={lead?.leadSource?.name || 'Nomaʼlum'}
                      disabled
                      readOnly
                      className="h-9 text-sm bg-neutral-50 dark:bg-neutral-950 border-border disabled:cursor-not-allowed disabled:opacity-100 disabled:text-neutral-500 dark:text-neutral-400"
                    />
                  </div>
                </div>

                {isUniversityServiceType ? (
                  <div className="grid grid-cols-1 gap-3 rounded-xl border border-border/60 bg-neutral-200/20 dark:bg-neutral-800/20 p-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">Universitet</label>
                      <Select
                        value={universityId || undefined}
                        onValueChange={(value) => {
                          setUniversityId(value)
                          setFacultyId('')
                          setProgramDegree('')
                          setProgramId('')
                        }}
                      >
                        <SelectTrigger className="h-9 text-sm bg-neutral-50 dark:bg-neutral-950 border-border">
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
                      <label className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">Fakultet</label>
                      <Select
                        value={facultyId || undefined}
                        onValueChange={(value) => {
                          setFacultyId(value)
                          setProgramId('')
                        }}
                        disabled={!universityId}
                      >
                        <SelectTrigger className="h-9 text-sm bg-neutral-50 dark:bg-neutral-950 border-border">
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
                      <label className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">Daraja</label>
                      <Select
                        value={programDegree || undefined}
                        onValueChange={(value) => {
                          setProgramDegree(value)
                          setProgramId('')
                        }}
                        disabled={!universityId}
                      >
                        <SelectTrigger className="h-9 text-sm bg-neutral-50 dark:bg-neutral-950 border-border">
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
                      <label className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">Dastur</label>
                      <Select
                        value={programId || undefined}
                        onValueChange={(value) => {
                          setProgramId(value)
                        }}
                        disabled={!universityId || programsByDegree.length === 0}
                      >
                        <SelectTrigger className="h-9 text-sm bg-neutral-50 dark:bg-neutral-950 border-border">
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
            <div className="space-y-4 rounded-2xl border border-border/70 bg-neutral-50/85 dark:bg-neutral-900/65 p-5 shadow-sm">
              <h3 className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase tracking-widest border-b border-border/50 pb-2">
                Qo'shimcha maydonlar
              </h3>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {customFieldDefinitions.map((field) => (
                  <div key={field.id} className="space-y-1">
                    <label className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">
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

          {/* Webform orqali kelgan qo'shimcha ma'lumotlar */}
          {webformPayload && (() => {
            const STANDARD_KEYS = new Set(["name", "fullName", "full_name", "fio", "ism",
              "customerName", "clientName", "firstName", "first_name", "lastName", "last_name",
              "familya", "email", "e_mail", "mail", "phone", "tel", "telefon", "mobile",
              "whatsapp", "message", "turnstileToken", "_hp_"])
            const knownCustomFieldKeys = new Set(customFieldDefinitions.map((f) => f.key))
            const extraEntries = Object.entries(webformPayload).filter(
              ([key, val]) =>
                !STANDARD_KEYS.has(key) &&
                !knownCustomFieldKeys.has(key) &&
                val !== null &&
                val !== undefined &&
                String(val).trim() !== ""
            )
            if (extraEntries.length === 0) return null
            return (
              <div className="space-y-3 rounded-2xl border border-border/70 bg-neutral-50/85 dark:bg-neutral-900/65 p-5 shadow-sm">
                <h3 className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase tracking-widest border-b border-border/50 pb-2">
                  Forma ma'lumotlari
                </h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {extraEntries.map(([key, val]) => (
                    <div key={key} className="space-y-0.5">
                      <p className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">{key}</p>
                      <p className="rounded-lg border border-border/60 bg-neutral-100/60 px-3 py-1.5 text-sm text-neutral-800 dark:bg-neutral-800/60 dark:text-neutral-200">
                        {String(val)}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )
          })()}

          <div className="space-y-4 rounded-2xl border border-border/70 bg-neutral-50/85 dark:bg-neutral-900/65 p-5 shadow-sm">
            <div className="flex items-center gap-2">
              <Zap size={18} className="text-orange-500" />
              <h3 className="text-sm font-bold uppercase tracking-wide">Bitimga o'tkazish</h3>
            </div>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              Zarur bo'lsa lidni bitimga o'tkazing. Tizim kontakt yaratadi va tanlangan voronka bosqichiga bitim qo'shadi.
            </p>
            
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">Voronka</label>
                <Select value={selectedPipelineId} onValueChange={(val) => {
                  setSelectedPipelineId(val)
                  const pipe = pipelines.find(p => p.id === val)
                  if (pipe?.stages && pipe.stages.length > 0) setSelectedStageId(pipe.stages[0].id)
                }}>
                  <SelectTrigger className="h-9 text-sm bg-neutral-50 dark:bg-neutral-950 border-border">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {pipelines.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">Mas'ul sotuvchi</label>
                <MemberPicker
                  value={selectedDealOwnerId ? { id: selectedDealOwnerId, name: null } : null}
                  onChange={(member) => setSelectedDealOwnerId(member?.id || '')}
                  placeholder="Bo'sh qoldirilsa joriy foydalanuvchi tanlanadi"
                  roleNames={['Sotuvchi']}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">Bosqich</label>
                <Select value={selectedStageId} onValueChange={setSelectedStageId}>
                  <SelectTrigger className="h-9 text-sm bg-neutral-50 dark:bg-neutral-950 border-border">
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

            </>
          ) : null}

          {activeTab === 'notes' ? (
          <div className="overflow-hidden rounded-2xl border border-neutral-200/70 bg-neutral-50/82 shadow-sm backdrop-blur-xl dark:border-neutral-800/70 dark:bg-neutral-900/65">
            <div className="flex items-center gap-2 border-b border-neutral-200/70 bg-neutral-100/70 p-4 dark:border-neutral-800/70 dark:bg-neutral-900/80">
              <MessageSquare size={16} className="text-neutral-500 dark:text-neutral-400" />
              <h3 className="text-xs font-bold uppercase tracking-widest text-neutral-500 dark:text-neutral-400">Eslatmalar</h3>
            </div>
            <div className="p-4 space-y-4">
              <MemberPicker
                value={mentionMember}
                onChange={handleMentionMember}
                placeholder="@ xodimni belgilang"
                purpose="mentions"
                className="max-w-xs"
              />
              <div className="flex gap-2">
                <Textarea 
                  placeholder="Yangi eslatma yozing... Mention uchun @email yoki @[Ism](userId)"
                  className="min-h-[80px] resize-none border-neutral-200 bg-neutral-50 text-sm dark:border-neutral-800 dark:bg-neutral-950"
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                />
                <Button className="h-auto shrink-0 bg-orange-500 text-white hover:bg-orange-600" onClick={handleAddNote}>
                  <Plus size={20} />
                </Button>
              </div>
              <div className="space-y-3">
                {lead?.notes?.map((note: LeadNote) => (
                  <div key={note.id} className="rounded-xl border border-neutral-200/70 bg-neutral-100/70 p-3 text-sm dark:border-neutral-800/70 dark:bg-neutral-950/60">
                    <p className="whitespace-pre-wrap break-words text-neutral-900 dark:text-neutral-100">{note.body}</p>
                    <div className="mt-2 flex items-center justify-between text-[10px] italic text-neutral-500 dark:text-neutral-400">
                      <span>{note.author?.name || 'Tizim'}</span>
                      <span>{new Date(note.createdAt).toLocaleString()}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
          ) : null}

          {activeTab === 'tasks' ? (
            <div className="rounded-2xl border border-neutral-200/70 bg-neutral-50/82 p-5 text-sm text-neutral-500 shadow-sm backdrop-blur-xl dark:border-neutral-800/70 dark:bg-neutral-900/65 dark:text-neutral-400">
              Bu lidga bog'langan vazifalar shu yerda ko'rsatiladi. Vazifa qo'shish uchun Vazifalar modulidagi yangi kanbandan foydalaniladi.
            </div>
          ) : null}
        </div>

        <div className="shrink-0 border-t border-neutral-200/70 bg-neutral-50/88 px-6 py-3 backdrop-blur-xl dark:border-neutral-800/70 dark:bg-neutral-950/88">
          <div className="flex items-center justify-between gap-4">
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              O'zgarishlarni saqlang yoki shu lidni bitimga o'tkazing.
            </p>
            <div className="flex items-center gap-2">
              <SaveToggle
                disabled={isSaving || isConverting}
                loading={isSaving}
                onClick={async () => {
                  await handleSaveLead()
                }}
                size="sm"
              />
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
      </DialogContent>
    </Dialog>
  )
}
