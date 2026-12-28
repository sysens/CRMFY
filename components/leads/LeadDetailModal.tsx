'use client'

import React, { useEffect, useState } from 'react'
import { 
  CheckCircle2, 
  BriefcaseBusiness,
  Zap,
  Loader2,
  Mail,
  MapPin,
  Save,
  Trash2,
  UserRound
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { MemberPicker } from '@/components/ui/MemberPicker'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { TimedUndoAction } from '@/components/ui/shimmer-button'
import { CustomFieldValueInput } from '@/components/custom-fields/CustomFieldValueInput'
import { LeadDetailSidePanels } from '@/components/leads/LeadDetailSidePanels'
import { RecordProfileModalShell } from '@/components/shared/record-profile-modal-shell'
import { toast } from 'sonner'
import { api, ApiError } from '@/lib/client/api'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import { useWorkspaceSettings } from '@/lib/client/hooks/use-workspace-settings'
import { LEAD_CONVERSION_STAGE_ID } from '@/components/leads/lead-board-state'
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
  pipelineId?: string | null
}

interface LeadNote {
  id: string
  body: string
  createdAt: string
  author?: { name: string | null }
  status?: 'pending' | 'failed'
}

interface LeadSource {
  name: string
  slug?: string | null
}

type ChannelProvider = 'telegram' | 'whatsapp' | 'instagram' | 'facebook' | 'tiktok'
type LeadDetailTab = 'info'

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

interface LeadTask {
  id: string
  title?: string | null
  description?: string | null
  dueAt: string
  isDone: boolean
  ownerId?: string | null
  owner?: { id: string; name: string | null } | null
  status?: 'pending' | 'failed'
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
  tasks?: LeadTask[]
  customFields?: FrontendCustomFieldEntry[]
}

interface CreateNoteResponse {
  note: LeadNote
}

interface CreateTaskResponse {
  task: LeadTask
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

function createPendingId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function getDefaultTaskDueAtIso(): string {
  const dueAt = new Date()
  dueAt.setHours(23, 59, 0, 0)
  if (dueAt.getTime() <= Date.now()) {
    dueAt.setDate(dueAt.getDate() + 1)
  }
  return dueAt.toISOString()
}

function buildTaskTitle(value: string): string {
  const trimmed = value.trim()
  return trimmed.length > 80 ? `${trimmed.slice(0, 77)}...` : trimmed
}

/** api.request 401/403 da o'zi ogohlantiradi — takroriy toast chiqarmaymiz; aks holda server xabarini ko'rsatamiz */
function resolveErrorToastMessage(error: unknown, fallback: string): string | null {
  if (error instanceof ApiError && (error.status === 401 || error.status === 403)) return null
  return error instanceof Error && error.message ? error.message : fallback
}

export const LeadDetailModal = ({ leadId, onClose, onUpdated, pipelineId }: LeadDetailModalProps) => {
  const { isEnabled } = useWorkspaceSettings()
  const isEducationEnabled = isEnabled('education')
  const [lead, setLead] = useState<Lead | null>(null)
  /** Serverdagi joriy status — faqat o'zgargan bo'lsa PATCH'da yuboriladi */
  const [persistedStatus, setPersistedStatus] = useState<string | null>(null)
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
  const [pendingNotes, setPendingNotes] = useState<LeadNote[]>([])
  const [newTask, setNewTask] = useState('')
  const [taskOwner, setTaskOwner] = useState<{ id: string; name: string | null } | null>(null)
  const [pendingTasks, setPendingTasks] = useState<LeadTask[]>([])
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
  const activeTab: LeadDetailTab = 'info'
  const selectedServiceType = serviceTypes.find((serviceType) => serviceType.id === serviceTypeId) ?? null
  const selectedServiceTypeKey = selectedServiceType?.key ?? 'general'
  // Universitet/fakultet/dastur tanlovi faqat "education" moduli yoqilgan workspace'larda.
  const isUniversityServiceType = isEducationEnabled && selectedServiceTypeKey === 'university'
  const faculties = selectedUniversityDetails?.faculties ?? []
  const programs = React.useMemo(() => selectedUniversityDetails?.programs ?? [], [selectedUniversityDetails])
  const programDegreeOptions = React.useMemo(() => deriveProgramDegreeOptions(programs), [programs])
  const programsByDegree = programs.filter((program) => {
    const matchesDegree = programDegree ? program.degree === programDegree : true
    const matchesFaculty = facultyId ? program.facultyId === facultyId : true
    return matchesDegree && matchesFaculty
  })
  const sidePanelNotes = React.useMemo(
    () => [...pendingNotes, ...(lead?.notes ?? [])],
    [lead?.notes, pendingNotes]
  )
  const sidePanelTasks = React.useMemo(
    () => [...pendingTasks, ...(lead?.tasks ?? [])],
    [lead?.tasks, pendingTasks]
  )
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
    setPersistedStatus(leadData.status)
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
      const params = pipelineId ? `?pipelineId=${encodeURIComponent(pipelineId)}` : ''
      const data = await api.request<{ stages?: LeadStageOption[] }>(`/api/leads/stages${params}`)
      setLeadStages(Array.isArray(data.stages) ? data.stages : [])
    } catch (error) {
      if (!(error instanceof ApiError)) {
        toast.error("Lid bosqichlarini yuklab bo'lmadi")
      }
      setLeadStages([])
    }
  }, [pipelineId])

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
          // Status faqat o'zgargan bo'lsa yuboriladi (server CONVERTED'ga PATCH'ni rad etadi).
          ...(lead.status !== persistedStatus ? { status: lead.status } : {}),
          pipelineId: pipelineId || null,
          serviceTypeId: serviceTypeId || null,
          // "education" moduli o'chiq bo'lsa ta'lim maydonlarini yubormaymiz (mavjud qiymatlar o'chmaydi).
          ...(isEducationEnabled
            ? {
                universityId: isUniversityServiceType ? universityId || null : null,
                facultyId: isUniversityServiceType ? facultyId || null : null,
                programId: isUniversityServiceType ? programId || null : null,
              }
            : {}),
          customFields: buildCustomFieldPayload(customFieldValues),
        }),
      })
      applyLeadSnapshot(updated)
      onUpdated()
      if (!options?.silent) {
        toast.success("Ma'lumotlar saqlandi")
      }
      return updated
    } catch (error) {
      const message = resolveErrorToastMessage(error, 'Xatolik yuz berdi')
      if (message) toast.error(message)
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
    } catch (error) {
      const message = resolveErrorToastMessage(error, 'Konvertatsiya qilishda xatolik')
      if (message) toast.error(message)
    } finally {
      setIsConverting(false)
    }
  }

  const handleAddNote = async () => {
    const body = newNote.trim()
    if (!body) return

    const pendingId = createPendingId('note')
    const pendingNote: LeadNote = {
      id: pendingId,
      body,
      createdAt: new Date().toISOString(),
      author: { name: 'Siz' },
      status: 'pending',
    }

    setNewNote('')
    setPendingNotes((current) => [pendingNote, ...current])
    try {
      const response = await api.request<CreateNoteResponse>(`/api/leads/${leadId}/notes`, {
        method: 'POST',
        body: JSON.stringify({ body })
      })
      setPendingNotes((current) => current.filter((note) => note.id !== pendingId))
      setLead((current) =>
        current
          ? {
              ...current,
              notes: [response.note, ...(current.notes ?? [])],
            }
          : current
      )
      toast.success('Eslatma qoʻshildi')
    } catch {
      setPendingNotes((current) =>
        current.map((note) => (note.id === pendingId ? { ...note, status: 'failed' } : note))
      )
      setNewNote((current) => current || body)
      toast.error('Eslatma qoʻshishda xatolik')
    }
  }

  const handleAddTask = async () => {
    const description = newTask.trim()
    if (!description) return

    const dueAt = getDefaultTaskDueAtIso()
    const title = buildTaskTitle(description)
    const pendingId = createPendingId('task')
    const pendingTask: LeadTask = {
      id: pendingId,
      title,
      description,
      dueAt,
      isDone: false,
      ownerId: taskOwner?.id ?? null,
      owner: taskOwner,
      status: 'pending',
    }

    setNewTask('')
    setPendingTasks((current) => [pendingTask, ...current])
    try {
      const response = await api.request<CreateTaskResponse>('/api/tasks', {
        method: 'POST',
        body: JSON.stringify({
          type: 'message',
          title,
          description,
          dueAt,
          leadId,
          ownerId: taskOwner?.id,
          assigneeIds: taskOwner ? [taskOwner.id] : undefined,
        }),
      })
      setPendingTasks((current) => current.filter((task) => task.id !== pendingId))
      setLead((current) =>
        current
          ? {
              ...current,
              tasks: [response.task, ...(current.tasks ?? [])],
            }
          : current
      )
      onUpdated()
      toast.success("Vazifa qo'shildi")
    } catch {
      setPendingTasks((current) =>
        current.map((task) => (task.id === pendingId ? { ...task, status: 'failed' } : task))
      )
      setNewTask((current) => current || description)
      toast.error("Vazifa qo'shishda xatolik")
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

  const leadTitle = lead?.title || leadDisplayName
  const leadStageName = leadStages.find((stage) => stage.id === lead?.status)?.name || lead?.status || 'Bosqich belgilanmagan'
  const avatarFallback = (leadDisplayName.trim().slice(0, 1) || 'L').toUpperCase()
  const profileChips = [
    leadStageName,
    lead?.leadSource?.name,
    lead?.serviceType?.name || selectedServiceType?.name,
    isEducationEnabled ? lead?.university?.name : null,
  ].filter((value): value is string => Boolean(value))
  const directionLabel = isEducationEnabled
    ? lead?.university?.name || lead?.faculty?.name || "Yo'nalish belgilanmagan"
    : lead?.serviceType?.name || selectedServiceType?.name || "Yo'nalish belgilanmagan"

  return (
    <Dialog open onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="left-4 top-4 flex h-[calc(100vh-2rem)] max-h-[calc(100vh-2rem)] w-[calc(100vw-2rem)] max-w-none translate-x-0 translate-y-0 gap-0 overflow-hidden rounded-none border-0 bg-transparent p-0 shadow-none backdrop-blur-none sm:max-w-none dark:border-0 dark:bg-transparent dark:shadow-none"
      >
        <DialogTitle className="sr-only">{leadTitle}</DialogTitle>
        <DialogDescription className="sr-only">
          Lid tafsilotlari, holati, maxsus maydonlari va eslatmalarini boshqarish paneli.
        </DialogDescription>
        <RecordProfileModalShell<LeadDetailTab>
          activeTab={activeTab}
          actions={[
            {
              disabled: isSaving || isConverting || !selectedPipelineId || !selectedStageId || lead?.status === 'CONVERTED',
              icon: <Zap aria-hidden="true" />,
              label: "Bitimga o'tkazish",
              onClick: () => void handleConvert(),
              tone: 'primary',
            },
          ]}
          avatarFallback={avatarFallback}
          chips={profileChips}
          metaItems={[
            {
              icon: <Mail aria-hidden="true" />,
              label: lead?.email || usernameValue || 'Kontakt kiritilmagan',
            },
            {
              icon: <MapPin aria-hidden="true" />,
              label: directionLabel,
            },
            {
              icon: <BriefcaseBusiness aria-hidden="true" />,
              label: ownerLabel || "Mas'ul belgilanmagan",
            },
          ]}
          onClose={onClose}
          onTabChange={() => undefined}
          showTabs={false}
          sidePanels={
            <LeadDetailSidePanels
              mentionMember={mentionMember}
              newTask={newTask}
              newNote={newNote}
              notes={sidePanelNotes}
              taskOwner={taskOwner}
              tasks={sidePanelTasks}
              onAddNote={handleAddNote}
              onAddTask={handleAddTask}
              onMentionMemberChange={handleMentionMember}
              onNewNoteChange={setNewNote}
              onNewTaskChange={setNewTask}
              onTaskOwnerChange={setTaskOwner}
            />
          }
          subtitle={`Lid ID: ${lead?.id || leadId}`}
          tabs={[
            { value: 'info', label: 'Profil', icon: <UserRound aria-hidden="true" /> },
          ]}
          title={leadTitle}
          verified={lead?.status === 'CONVERTED'}
          footer={
            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                {canDeleteLead ? (
                  <TimedUndoAction
                    className="h-10"
                    deleteLabel="Lidni o'chirish"
                    disabled={isDeleting}
                    icon={<Trash2 className="h-4 w-4" />}
                    onConfirm={handleDeleteLead}
                    undoLabel="Bekor qilish"
                  />
                ) : null}
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={onClose}
                  disabled={isSaving || isConverting}
                  className="min-w-28 rounded-md border-neutral-700 bg-neutral-900 text-neutral-200 hover:bg-neutral-800"
                >
                  Bekor qilish
                </Button>
                <Button
                  type="button"
                  onClick={() => void handleSaveLead()}
                  disabled={isSaving || isConverting}
                  className="min-w-28 rounded-md bg-neutral-100 text-neutral-950 hover:bg-white"
                >
                  {isSaving ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Save className="mr-2 h-4 w-4" aria-hidden="true" />
                  )}
                  Saqlash
                </Button>
                <Button
                  type="button"
                  onClick={handleConvert}
                  disabled={isSaving || isConverting || !selectedPipelineId || !selectedStageId || lead?.status === 'CONVERTED'}
                  className="min-w-40 rounded-md bg-neutral-100 text-neutral-950 hover:bg-white"
                >
                  {isConverting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 size={16} className="mr-2" />}
                  Bitimga o'tkazish
                </Button>
              </div>
            </div>
          }
        >
          <>
          <div className="grid grid-cols-1 gap-4">
            <div className="space-y-4 rounded-md border border-neutral-800 bg-neutral-900 p-4 shadow-sm">
              <h3 className="border-b border-neutral-800 pb-2 text-xs font-bold uppercase tracking-wide text-neutral-200">Asosiy maʼlumotlar</h3>
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">Ism</label>
                    <Input 
                      value={lead?.firstName || ''} 
                      onChange={(e) => lead && setLead({...lead, firstName: e.target.value})}
                      className="h-9 rounded-md border-neutral-700 bg-neutral-950 text-sm text-neutral-100"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">Familya</label>
                    <Input 
                      value={lead?.lastName || ''} 
                      onChange={(e) => lead && setLead({...lead, lastName: e.target.value})}
                      className="h-9 rounded-md border-neutral-700 bg-neutral-950 text-sm text-neutral-100"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">Telefon</label>
                    <Input 
                      value={lead?.phone || ''} 
                      onChange={(e) => lead && setLead({...lead, phone: e.target.value})}
                      className="h-9 rounded-md border-neutral-700 bg-neutral-950 text-sm text-neutral-100"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">{usernameLabel}</label>
                    <Input
                      value={usernameValue}
                      disabled
                      readOnly
                      placeholder="Username mavjud emas"
                      className="h-9 rounded-md border-neutral-700 bg-neutral-950 text-sm text-neutral-400 disabled:cursor-not-allowed disabled:opacity-100 disabled:text-neutral-500"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-4 rounded-md border border-neutral-800 bg-neutral-900 p-4 shadow-sm">
              <h3 className="border-b border-neutral-800 pb-2 text-xs font-bold uppercase tracking-wide text-neutral-200">Holat va Manba</h3>
              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-3">
                  <div className="min-w-0 space-y-1">
                    <label className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">Holati</label>
                    <Select 
                      value={lead?.status} 
                      onValueChange={(val) => lead && setLead({ ...lead, status: val })}
                    >
                      <SelectTrigger className="h-9 rounded-md border-neutral-700 bg-neutral-950 text-sm text-neutral-100">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {leadStages
                          // "Bitimga o'tdi" ga faqat "Bitimga o'tkazish" amali orqali o'tiladi.
                          .filter((stage) => stage.id !== LEAD_CONVERSION_STAGE_ID || stage.id === persistedStatus)
                          .map((stage) => (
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
                      <SelectTrigger className="h-9 rounded-md border-neutral-700 bg-neutral-950 text-sm text-neutral-100">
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
                      className="h-9 rounded-md border-neutral-700 bg-neutral-950 text-sm text-neutral-400 disabled:cursor-not-allowed disabled:opacity-100 disabled:text-neutral-500"
                    />
                  </div>
                </div>

                {isUniversityServiceType ? (
                  <div className="grid grid-cols-1 gap-3 rounded-md border border-neutral-800 bg-neutral-950 p-3 sm:grid-cols-2">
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
                        <SelectTrigger className="h-9 rounded-md border-neutral-700 bg-neutral-900 text-sm text-neutral-100">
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
                        <SelectTrigger className="h-9 rounded-md border-neutral-700 bg-neutral-900 text-sm text-neutral-100">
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
                        <SelectTrigger className="h-9 rounded-md border-neutral-700 bg-neutral-900 text-sm text-neutral-100">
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
                        <SelectTrigger className="h-9 rounded-md border-neutral-700 bg-neutral-900 text-sm text-neutral-100">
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
            <div className="space-y-4 rounded-md border border-neutral-800 bg-neutral-900 p-4 shadow-sm">
              <h3 className="border-b border-neutral-800 pb-2 text-xs font-bold uppercase tracking-wide text-neutral-200">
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
              <div className="space-y-3 rounded-md border border-neutral-800 bg-neutral-900 p-4 shadow-sm">
                <h3 className="border-b border-neutral-800 pb-2 text-xs font-bold uppercase tracking-wide text-neutral-200">
                  Forma ma'lumotlari
                </h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {extraEntries.map(([key, val]) => (
                    <div key={key} className="space-y-0.5">
                      <p className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">{key}</p>
                      <p className="rounded-md border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-sm text-neutral-200">
                        {String(val)}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )
          })()}

          <div className="space-y-4 rounded-md border border-neutral-800 bg-neutral-900 p-4 shadow-sm">
            <div className="flex items-center gap-2">
              <Zap size={18} className="text-neutral-500" />
              <h3 className="text-xs font-bold uppercase tracking-wide text-neutral-200">Bitimga o'tkazish</h3>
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
                <SelectTrigger className="h-9 rounded-md border-neutral-700 bg-neutral-950 text-sm text-neutral-100">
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
                  purpose="mentions"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">Bosqich</label>
                <Select value={selectedStageId} onValueChange={setSelectedStageId}>
                  <SelectTrigger className="h-9 rounded-md border-neutral-700 bg-neutral-950 text-sm text-neutral-100">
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
        </RecordProfileModalShell>
      </DialogContent>
    </Dialog>
  )
}
