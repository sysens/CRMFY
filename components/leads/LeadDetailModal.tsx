'use client'

import React, { useEffect, useState } from 'react'
import { 
  CheckCircle2, 
  BriefcaseBusiness,
  Zap,
  Loader2,
  Mail,
  MapPin,
  Phone,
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
import { getAutomationEventDetails, getAutomationEventText, isAutomationEvent } from '@/components/deals/automation/automationTimeline'
import { LeadDetailSidePanels } from '@/components/leads/LeadDetailSidePanels'
import { RecordProfileModalShell } from '@/components/shared/record-profile-modal-shell'
import { useAttemptClose } from '@/components/shared/use-attempt-close'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { api } from '@/lib/client/api'
import { pickChanged } from '@/lib/client/changed-fields'
import { resolveErrorToastMessage } from '@/lib/client/error-handling'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import { useWorkspaceSettings } from '@/lib/client/hooks/use-workspace-settings'
import type { CustomFieldDefinition } from '@/lib/types/inbox'
import type { CustomFieldFormValue, FrontendCustomFieldEntry } from '@/lib/client/custom-fields'
import {
  buildCustomFieldPayload,
  getMissingRequiredCustomFields,
  hasFilledCustomFieldValue,
  parseCustomFieldFormValues,
} from '@/lib/client/custom-fields'
import {
  fetchServiceTypes,
  fetchUniversitiesForPreference,
  fetchUniversityDetails,
  withSavedOption,
  type ProgramOption,
  type ServiceTypeOption,
  type UniversityOption,
  type UniversityDetails,
} from '@/lib/client/entity-preferences'
import { deriveProgramDegreeOptions } from '@/lib/program-degrees'
import { addMention, encodeMentions, type MentionedMember } from '@/lib/shared/mentions'

interface LeadDetailModalProps {
  leadId: string
  onClose: () => void
  onUpdated: () => void
  pipelineId?: string | null
  leadPipelines?: Pipeline[]
  /** Serverdan "lid o'zgardi" xabari kelganda oshadi */
  changeCount?: number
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
  name?: string | null
  phone?: string | null
  email?: string | null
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
  isConversion?: boolean
}

interface LeadTask {
  id: string
  title?: string | null
  description?: string | null
  dueAt: string
  isDone: boolean
  ownerId?: string | null
  owner?: { id: string; name: string | null } | null
  assignees?: Array<{ id: string }>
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

interface WebformEntry {
  key: string
  label: string
  value: string
}

const WEBFORM_SERVICE_KEYS = new Set(['turnstileToken', '_hp_', '_redirect'])
/** Lidning ismi, emaili yoki telefoniga yozilishi mumkin bo'lgan forma kalitlari */
const WEBFORM_LEAD_KEYS = new Set([
  'name', 'fullName', 'full_name', 'fio', 'ism', 'customerName', 'clientName', 'firstName', 'first_name',
  'lastName', 'last_name', 'familiya', 'familya', 'email', 'e_mail', 'mail', 'phone', 'tel', 'telefon', 'mobile', 'whatsapp',
])

/** Forma javoblari; lidning o'zida ko'rinib turgan ism, email va telefon takrorlanmaydi. */
function buildWebformEntries(
  payload: Record<string, unknown>,
  labels: Record<string, string>,
  lead: Lead
): WebformEntry[] {
  const toDigits = (text: string) => text.replace(/\D/g, '')
  const leadName = (lead.name || [lead.firstName, lead.lastName].filter(Boolean).join(' ')).toLowerCase()
  const isOnLead = (value: string) =>
    leadName.includes(value.toLowerCase()) ||
    lead.email?.toLowerCase() === value.toLowerCase() ||
    (toDigits(value).length >= 7 && toDigits(lead.phone ?? '').endsWith(toDigits(value)))

  return Object.entries(payload).flatMap(([key, raw]) => {
    const value = String(raw ?? '').trim()
    if (!value || WEBFORM_SERVICE_KEYS.has(key) || (WEBFORM_LEAD_KEYS.has(key) && isOnLead(value))) return []
    return [{ key, label: labels[key] ?? (key === 'message' ? 'Xabar' : key), value }]
  })
}

/** Ismi faqat `name`da turgan lidda ism va familiya maydonlari shundan to'ldiriladi */
function withSplitName(lead: Lead): Lead {
  if (lead.firstName?.trim() || lead.lastName?.trim() || !lead.name?.trim()) return lead
  const [firstName, ...rest] = lead.name.trim().split(/\s+/)
  return { ...lead, firstName, lastName: rest.join(' ') }
}

/** Robot izohi o'z matni bilan, qolgan robot hodisalari (SMS ketmadi, mas'ul o'zgardi...) bitim tarixidagi matn bilan */
function buildRobotNote(event: { id: string; type: string; createdAt: string; payloadJson: Record<string, unknown> | null }): LeadNote {
  const payload = event.payloadJson ?? {}
  if (event.type === 'automation.comment_added' && typeof payload.comment === 'string') {
    return { id: event.id, body: payload.comment, createdAt: event.createdAt, author: { name: 'Robot' } }
  }
  const details = getAutomationEventDetails(payload).map(({ label, value }) => `${label}: ${value}`)
  return {
    id: event.id,
    body: [getAutomationEventText(event.type), ...details].join('. '),
    createdAt: event.createdAt,
    author: { name: 'Tizim' },
  }
}

function createPendingId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

/** Bugun 23:59 — datetime-local maydoni formatida */
function getDefaultTaskDueAt(): string {
  return format(new Date(), "yyyy-MM-dd'T'23:59")
}

function buildTaskTitle(value: string): string {
  const trimmed = value.trim()
  return trimmed.length > 80 ? `${trimmed.slice(0, 77)}...` : trimmed
}

export const LeadDetailModal = ({ leadId, onClose, onUpdated, pipelineId, leadPipelines, changeCount = 0 }: LeadDetailModalProps) => {
  const { isEnabled } = useWorkspaceSettings()
  const isEducationEnabled = isEnabled('education')
  const [lead, setLead] = useState<Lead | null>(null)
  /** Forma to'ldirilgan paytdagi lid: saqlashda faqat undan farq qiladigan maydonlar yuboriladi */
  const [savedLead, setSavedLead] = useState<Lead | null>(null)
  /** Serverdagi joriy status — faqat o'zgargan bo'lsa PATCH'da yuboriladi */
  const [persistedStatus, setPersistedStatus] = useState<string | null>(null)
  const [selectedOwner, setSelectedOwner] = useState<{ id: string; name: string | null } | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [isConverting, setIsConverting] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [pipelines, setPipelines] = useState<Pipeline[]>([])
  const [leadStages, setLeadStages] = useState<LeadStageOption[]>([])
  /** Semantik status (NEW, JUNK...) shu voronkaning qaysi ustunida ko'rinadi */
  const [statusColumns, setStatusColumns] = useState<Record<string, string>>({})
  const [permissions, setPermissions] = useState<Record<string, Record<string, boolean>>>({})
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const isDeletePendingRef = React.useRef(false)
  const [webformEntries, setWebformEntries] = useState<WebformEntry[]>([])
  const [selectedPipelineId, setSelectedPipelineId] = useState('')
  const [selectedStageId, setSelectedStageId] = useState('')
  const [selectedDealOwnerId, setSelectedDealOwnerId] = useState('')
  const [newNote, setNewNote] = useState('')
  const [mentionMember, setMentionMember] = useState<{ id: string; name: string | null } | null>(null)
  const mentionedRef = React.useRef<MentionedMember[]>([])
  const [pendingNotes, setPendingNotes] = useState<LeadNote[]>([])
  const [robotNotes, setRobotNotes] = useState<LeadNote[]>([])
  const [newTask, setNewTask] = useState('')
  const [taskDueAt, setTaskDueAt] = useState(getDefaultTaskDueAt)
  const [taskOwner, setTaskOwner] = useState<{ id: string; name: string | null } | null>(null)
  const [pendingTasks, setPendingTasks] = useState<LeadTask[]>([])
  const [loadedDefinitions, setLoadedDefinitions] = useState<{ key: string; items: CustomFieldDefinition[] } | null>(null)
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, CustomFieldFormValue>>({})
  const [serviceTypes, setServiceTypes] = useState<ServiceTypeOption[]>([])
  const [serviceTypeId, setServiceTypeId] = useState('')
  /** Yo'nalishsiz lidga "general" o'zi qo'yiladi, bu foydalanuvchining tahriri emas */
  const [isServiceTypePicked, setIsServiceTypePicked] = useState(false)
  const [universities, setUniversities] = useState<UniversityOption[]>([])
  const [selectedUniversityDetails, setSelectedUniversityDetails] = useState<UniversityDetails | null>(null)
  const [universityId, setUniversityId] = useState('')
  const [facultyId, setFacultyId] = useState('')
  const [programDegree, setProgramDegree] = useState('')
  const [programId, setProgramId] = useState('')
  const activeTab: LeadDetailTab = 'info'
  // Server bilan bir xil: birovning lidini faqat edit_all bilan o'zgartirish mumkin, egasizi hammaga ochiq
  const canEditLead =
    Boolean(permissions.leads?.edit) &&
    (Boolean(permissions.leads?.edit_all) || !lead?.owner || lead.owner.id === currentUserId)
  const canConvertLead = canEditLead && Boolean(permissions.deals?.create)
  const canDeleteLead =
    Boolean(permissions.leads?.delete) &&
    (Boolean(permissions.leads?.delete_all) || (currentUserId !== null && lead?.owner?.id === currentUserId))
  // Havola orqali ochilgan lid doskada tanlanganidan boshqa voronkada turishi mumkin
  const leadPipelineId =
    leadPipelines?.find((pipeline) => pipeline.stages?.some((stage) => stage.id === persistedStatus))?.id ?? pipelineId
  const currentStageId = lead ? statusColumns[lead.status] ?? lead.status : undefined
  const persistedStageId = persistedStatus ? statusColumns[persistedStatus] ?? persistedStatus : null
  // Ro'yxat yuklanmasa ham lidning o'z yo'nalishi ma'lum — maydonlar "general"ga almashib qolmasin
  const selectedServiceType =
    serviceTypes.find((serviceType) => serviceType.id === serviceTypeId) ??
    (lead?.serviceType?.id === serviceTypeId ? lead.serviceType : null)
  const selectedServiceTypeKey = selectedServiceType?.key ?? 'general'
  const customFieldDefinitions = loadedDefinitions?.key === selectedServiceTypeKey ? loadedDefinitions.items : []
  // Universitet/fakultet/dastur tanlovi faqat "education" moduli yoqilgan workspace'larda.
  const isUniversityServiceType = isEducationEnabled && selectedServiceTypeKey === 'university'
  const faculties = selectedUniversityDetails?.faculties ?? []
  const programs = React.useMemo(
    () =>
      withSavedOption<ProgramOption>(
        selectedUniversityDetails?.programs ?? [],
        lead?.program && universityId === lead.universityId ? { ...lead.program, facultyId: lead.facultyId } : null
      ),
    [lead, selectedUniversityDetails, universityId]
  )
  const programDegreeOptions = React.useMemo(() => deriveProgramDegreeOptions(programs), [programs])
  const programsByDegree = programs.filter((program) => {
    const matchesDegree = programDegree ? program.degree === programDegree : true
    const matchesFaculty = facultyId ? program.facultyId === facultyId : true
    return matchesDegree && matchesFaculty
  })
  const sidePanelNotes = React.useMemo(
    () => [
      ...pendingNotes,
      ...[...(lead?.notes ?? []), ...robotNotes].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
    ],
    [lead?.notes, pendingNotes, robotNotes]
  )
  const sidePanelTasks = React.useMemo(
    () => [...pendingTasks, ...(lead?.tasks ?? [])],
    [lead?.tasks, pendingTasks]
  )
  const leadDisplayName =
    [lead?.firstName, lead?.lastName].filter(Boolean).join(' ').trim() ||
    lead?.name ||
    lead?.contact?.name ||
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
    setSavedLead(leadData)
    setLead(withSplitName(leadData))
    setPersistedStatus(leadData.status)
    setSelectedOwner(leadData.owner ? { id: leadData.owner.id, name: leadData.owner.name || leadData.owner.email } : null)
    setCustomFieldValues(parseCustomFieldFormValues(leadData.customFields))
    setServiceTypeId(leadData.serviceTypeId || '')
    setIsServiceTypePicked(false)
    setUniversityId(leadData.universityId || '')
    setFacultyId(leadData.facultyId || '')
    setProgramId(leadData.programId || '')
    setProgramDegree(leadData.program?.degree || '')
  }, [])

  // fetchLead qayta ishlaydigan holatlar (leadId yoki onClose almashsa) yana yuklanish belgisi bilan boshlanadi
  const [loadedFor, setLoadedFor] = useState({ leadId, onClose })
  if (loadedFor.leadId !== leadId || loadedFor.onClose !== onClose) {
    setLoadedFor({ leadId, onClose })
    setIsLoading(true)
  }

  const fetchLead = React.useCallback(
    () =>
      fetch(`/api/leads/${leadId}`)
        .then(async (res) => {
          if (!res.ok) throw new Error('Not found')
          const data = await res.json()
          const leadData = (data?.lead ?? data) as Lead
          applyLeadSnapshot(leadData)

          // Webform submission payload'ni va robot yozuvlarini timeline event'lardan yuklaymiz
          try {
            const tlRes = await fetch(`/api/leads/${leadId}/timeline?limit=200`)
            if (tlRes.ok) {
              const tlData = await tlRes.json()
              const events: Array<{ id: string; type: string; createdAt: string; payloadJson: Record<string, unknown> }> =
                tlData.events ?? tlData ?? []
              setRobotNotes(events.filter((e) => isAutomationEvent(e.type)).map(buildRobotNote))
              const webformEvent = events.find(
                (e) => e.type === 'webform_webhook_submission' || e.type === 'webform_submission'
              )
              if (webformEvent?.payloadJson?.payload && typeof webformEvent.payloadJson.payload === 'object') {
                setWebformEntries(
                  buildWebformEntries(
                    webformEvent.payloadJson.payload as Record<string, unknown>,
                    (webformEvent.payloadJson.fieldLabels ?? {}) as Record<string, string>,
                    leadData
                  )
                )
              }
            }
          } catch {
            // Timeline yuklanmasa ham modal ishlayveradi
          }
        })
        .catch(() => {
          toast.error('Lid maʼlumotlarini yuklab boʻlmadi')
          onClose()
        })
        .finally(() => setIsLoading(false)),
    [applyLeadSnapshot, leadId, onClose]
  )

  const fetchPipelines = React.useCallback(
    () =>
      fetch('/api/pipelines?purpose=deals')
        .then((res) => res.json())
        .then((data) => {
          setPipelines(data.pipelines || [])
          if (data.pipelines?.length > 0) {
            setSelectedPipelineId(data.pipelines[0].id)
            if (data.pipelines[0].stages?.length > 0) {
              setSelectedStageId(data.pipelines[0].stages[0].id)
            }
            setSelectedDealOwnerId('')
          }
        })
        .catch(() => setPipelines([])),
    []
  )

  useEffect(() => {
    // Kechikkan javob boshqa voronka bosqichlarini qaytarib qo'ymasligi uchun
    let cancelled = false
    const params = leadPipelineId ? `?pipelineId=${encodeURIComponent(leadPipelineId)}` : ''
    void api.request<{ stages?: LeadStageOption[]; statusColumns?: Record<string, string> }>(`/api/leads/stages${params}`)
      .then((data) => {
        if (cancelled) return
        setLeadStages(Array.isArray(data.stages) ? data.stages : [])
        setStatusColumns(data.statusColumns ?? {})
      })
      .catch((error: unknown) => {
        if (cancelled) return
        const message = resolveErrorToastMessage(error, "Lid bosqichlarini yuklab bo'lmadi")
        if (message) toast.error(message)
        setLeadStages([])
        setStatusColumns({})
      })
    return () => {
      cancelled = true
    }
  }, [leadPipelineId])

  const fetchPermissions = React.useCallback(
    () =>
      Promise.all([
        fetch('/api/me/permissions', { credentials: 'include', cache: 'no-store' }),
        fetch('/api/me', { credentials: 'include' }),
      ])
        .then(async ([permissionsRes, meRes]) => {
          if (meRes.ok) {
            const me = (await meRes.json()) as { user?: { id?: string } }
            setCurrentUserId(me.user?.id ?? null)
          }
          if (permissionsRes.ok) {
            const data = (await permissionsRes.json()) as { permissions?: Record<string, Record<string, boolean>> }
            setPermissions(data.permissions ?? {})
          }
        })
        .catch(() => setPermissions({})),
    []
  )

  useEffect(() => {
    void fetchLead()
    void fetchPipelines()
    void fetchPermissions()
    void fetchServiceTypes()
      .then((types) => {
        setServiceTypes(types)
        if (types.length === 0) {
          setServiceTypeId('')
          return
        }
        const general = types.find((serviceType) => serviceType.key === 'general')
        // Lidda saqlangan yo'nalish ro'yxatda bo'lmasa ham (moduli o'chirilgan) almashmaydi
        setServiceTypeId((current) => current || general?.id || types[0].id)
      })
      .catch(() => setServiceTypes([]))
  }, [fetchLead, fetchPermissions, fetchPipelines, leadId])

  // Yo'nalishsiz lid (inbox, veb-forma) serverdagi kabi "general" maydonlari bilan ishlaydi
  useEffect(() => {
    // Kechikkan javob endi tanlanmagan yo'nalish maydonlarini qaytarib qo'ymasligi uchun
    let cancelled = false
    void api.request<{ definitions?: CustomFieldDefinition[] }>(
      `/api/custom-fields/definitions?entityType=lead&serviceTypeKey=${encodeURIComponent(selectedServiceTypeKey)}`
    )
      .then((data) => {
        if (!cancelled) setLoadedDefinitions({ key: selectedServiceTypeKey, items: data.definitions || [] })
      })
      .catch(() => {
        if (!cancelled) setLoadedDefinitions(null)
      })
    return () => {
      cancelled = true
    }
  }, [selectedServiceTypeKey])

  // Yo'nalish universitetdan boshqasiga o'tsa tanlov tozalanadi; lid yuklanganda saqlangan fakultet/dastur qoladi
  const universityKey = isUniversityServiceType ? universityId : null
  const [prevUniversityKey, setPrevUniversityKey] = useState(universityKey)
  if (universityKey !== prevUniversityKey) {
    setPrevUniversityKey(universityKey)
    if (!universityKey) setSelectedUniversityDetails(null)
    if (universityKey === null) {
      setUniversities([])
      setUniversityId('')
      setFacultyId('')
      setProgramDegree('')
      setProgramId('')
    }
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

  const selectedProgram = programId
    ? selectedUniversityDetails?.programs.find((program) => program.id === programId)
    : undefined
  if (selectedProgram?.degree && !programDegree) setProgramDegree(selectedProgram.degree)

  const getChangedFields = (): Record<string, unknown> => {
    if (!lead || !savedLead) return {}

    const names = { firstName: lead.firstName || null, lastName: lead.lastName || null }
    const changedNames = pickChanged({ ...withSplitName(savedLead) }, names)
    const isServiceTypeChanged = isServiceTypePicked && serviceTypeId !== savedLead.serviceTypeId
    const education = {
      universityId: isUniversityServiceType ? universityId || null : null,
      facultyId: isUniversityServiceType ? facultyId || null : null,
      programId: isUniversityServiceType ? programId || null : null,
    }
    // "education" moduli o'chiq yoki yo'nalish hali aniqlanmagan (ro'yxat yuklanmagan) bo'lsa
    // ta'lim maydonlarini yubormaymiz (mavjud qiymatlar o'chmaydi).
    const isEducationChanged =
      isEducationEnabled &&
      Boolean(selectedServiceType) &&
      (isUniversityServiceType || isServiceTypeChanged) &&
      Object.keys(pickChanged({ ...savedLead }, education)).length > 0
    // Boshqa yo'nalish maydonlari yuborilsa server butun so'rovni rad etadi
    const customFields = buildCustomFieldPayload(
      pickChanged(parseCustomFieldFormValues(savedLead.customFields), customFieldValues) as typeof customFieldValues,
      []
    ).filter(({ fieldId }) => customFieldDefinitions.some((definition) => definition.id === fieldId))

    // Email bu oynada tahrirlanmaydi — yuborilsa, formadan kelgan yaroqsiz email butun saqlashni to'xtatardi.
    return {
      // Ism faqat `name`da turgan bo'lsa, bittasi yuborilganda server ikkinchisini bilmaydi
      ...(Object.keys(changedNames).length > 0 && !savedLead.firstName && !savedLead.lastName ? names : changedNames),
      ...pickChanged({ phone: savedLead.phone }, { phone: lead.phone || '' }),
      // Status faqat o'zgargan bo'lsa yuboriladi (server CONVERTED'ga PATCH'ni rad etadi).
      ...(currentStageId !== persistedStageId ? { status: lead.status } : {}),
      ...(selectedOwner && selectedOwner.id !== lead.owner?.id ? { ownerId: selectedOwner.id } : {}),
      ...(isServiceTypeChanged ? { serviceTypeId } : {}),
      ...(isEducationChanged ? education : {}),
      ...(customFields.length > 0 ? { customFields } : {}),
    }
  }
  const hasChangedFields = Object.keys(getChangedFields()).length > 0

  const keepEditsRef = React.useRef(false)
  useEffect(() => {
    keepEditsRef.current = hasChangedFields || isSaving
  })

  const seenChangeCountRef = React.useRef(changeCount)
  useEffect(() => {
    if (changeCount === seenChangeCountRef.current) return
    seenChangeCountRef.current = changeCount

    let cancelled = false
    void fetch(`/api/leads/${leadId}`)
      .then(async (res) => {
        if (!res.ok) return
        const data = await res.json()
        if (cancelled) return
        const fresh = (data?.lead ?? data) as Lead
        // Saqlanmagan tahrir bor: maydonlarga tegmaymiz, faqat eslatma va vazifalar yangilanadi
        if (keepEditsRef.current) {
          setLead((current) => (current ? { ...current, notes: fresh.notes, tasks: fresh.tasks } : current))
        } else {
          applyLeadSnapshot(fresh)
        }
      })
      .catch(() => {
        // Jim yangilash: tarmoq uzilsa ochiq oyna avvalgi holatida ishlayveradi
      })
    return () => {
      cancelled = true
    }
  }, [applyLeadSnapshot, changeCount, leadId])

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
        body: JSON.stringify({ ...getChangedFields(), pipelineId: leadPipelineId || null }),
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
    const text = newNote.trim()
    if (!text) return
    const mentioned = mentionedRef.current
    mentionedRef.current = []
    const body = encodeMentions(text, mentioned)

    const pendingId = createPendingId('note')
    const pendingNote: LeadNote = {
      id: pendingId,
      body,
      createdAt: new Date().toISOString(),
      author: { name: 'Siz' },
      status: 'pending',
    }

    setNewNote('')
    // Qayta yuborilgan matnning "Yuborilmadi" nusxasi ro'yxatda qolmasin
    setPendingNotes((current) => [
      pendingNote,
      ...current.filter((note) => note.status !== 'failed' || note.body !== body),
    ])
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
              // Jonli yangilanish shu eslatmani javobdan oldin olib kelgan bo'lishi mumkin
              notes: [response.note, ...(current.notes ?? []).filter((note) => note.id !== response.note.id)],
            }
          : current
      )
      onUpdated()
      toast.success('Eslatma qoʻshildi')
    } catch (error) {
      setPendingNotes((current) =>
        current.map((note) => (note.id === pendingId ? { ...note, status: 'failed' } : note))
      )
      setNewNote((current) => current || text)
      mentionedRef.current = [...mentioned, ...mentionedRef.current]
      const message = resolveErrorToastMessage(error, 'Eslatma qoʻshishda xatolik')
      if (message) toast.error(message)
    }
  }

  const handleAddTask = async () => {
    const description = newTask.trim()
    if (!description) return

    const dueAt = new Date(taskDueAt).toISOString()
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
    setPendingTasks((current) => [
      pendingTask,
      ...current.filter((task) => task.status !== 'failed' || task.description !== description),
    ])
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
      setTaskDueAt(getDefaultTaskDueAt())
      onUpdated()
      toast.success("Vazifa qo'shildi")
    } catch (error) {
      setPendingTasks((current) =>
        current.map((task) => (task.id === pendingId ? { ...task, status: 'failed' } : task))
      )
      setNewTask((current) => current || description)
      const message = resolveErrorToastMessage(error, "Vazifa qo'shishda xatolik")
      if (message) toast.error(message)
    }
  }

  // Server bilan bir xil: birovning vazifasini faqat edit_all bilan bajarilgan qilish mumkin
  const canCompleteTask = (task: LeadTask) =>
    Boolean(permissions.tasks?.edit) &&
    (Boolean(permissions.tasks?.edit_all) ||
      (currentUserId !== null &&
        (task.ownerId === currentUserId || Boolean(task.assignees?.some((assignee) => assignee.id === currentUserId)))))

  const handleToggleTask = async (task: LeadTask) => {
    const isDone = !task.isDone
    try {
      await api.tasks.complete(task.id, isDone)
      setLead((current) =>
        current
          ? { ...current, tasks: current.tasks?.map((item) => (item.id === task.id ? { ...item, isDone } : item)) }
          : current
      )
      onUpdated()
    } catch (error) {
      const message = resolveErrorToastMessage(error, 'Vazifa holatini yangilashda xatolik')
      if (message) toast.error(message)
    }
  }

  const handleMentionMember = (member: { id: string; name: string | null } | null) => {
    setMentionMember(null)
    if (!member) return

    const label = member.name?.trim() || 'Xodim'
    mentionedRef.current = addMention(mentionedRef.current, newNote, { id: member.id, name: label })
    setNewNote((current) => {
      const separator = current.length > 0 && !current.endsWith(' ') ? ' ' : ''
      return `${current}${separator}@${label} `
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

  const hasUnsentText = Boolean(newNote.trim() || newTask.trim())
  const attemptClose = useAttemptClose(hasChangedFields || hasUnsentText, () => {
    // Oyna yopilsa ortga sanash ham to'xtaydi — foydalanuvchi lid o'chdi deb o'ylamasin
    if (isDeletePendingRef.current) {
      toast.info("Lid o'chirilmadi: oyna ortga sanash tugamasdan yopildi")
    }
    onClose()
  })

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
  const leadStageName = leadStages.find((stage) => stage.id === currentStageId)?.name || lead?.status || 'Bosqich belgilanmagan'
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
  const leadEmail = lead?.email || lead?.contact?.email
  const leadPhone = lead?.phone || lead?.contact?.phone
  const ContactIcon = leadEmail ? Mail : leadPhone && !usernameValue ? Phone : UserRound

  return (
    <Dialog open onOpenChange={(nextOpen) => !nextOpen && void attemptClose()}>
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
          avatarFallback={avatarFallback}
          chips={profileChips}
          metaItems={[
            {
              icon: <ContactIcon aria-hidden="true" />,
              label: leadEmail || usernameValue || leadPhone || 'Kontakt kiritilmagan',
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
          onClose={() => void attemptClose()}
          onTabChange={() => undefined}
          showTabs={false}
          sidePanels={
            <LeadDetailSidePanels
              canAddNote={canEditLead}
              canAddTask={Boolean(permissions.tasks?.create)}
              canAssignTask={Boolean(permissions.tasks?.edit_all)}
              canCompleteTask={canCompleteTask}
              mentionMember={mentionMember}
              newTask={newTask}
              newNote={newNote}
              notes={sidePanelNotes}
              taskDueAt={taskDueAt}
              taskOwner={taskOwner}
              tasks={sidePanelTasks}
              onAddNote={handleAddNote}
              onAddTask={handleAddTask}
              onMentionMemberChange={handleMentionMember}
              onNewNoteChange={setNewNote}
              onNewTaskChange={setNewTask}
              onTaskDueAtChange={setTaskDueAt}
              onTaskOwnerChange={setTaskOwner}
              onToggleTask={handleToggleTask}
            />
          }
          subtitle={`Lid ID: ${lead?.id || leadId}`}
          tabs={[
            { value: 'info', label: 'Profil', icon: <UserRound aria-hidden="true" /> },
          ]}
          title={leadTitle}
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
                    onPendingChange={(pending) => {
                      isDeletePendingRef.current = pending
                    }}
                    undoLabel="Bekor qilish"
                  />
                ) : null}
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void attemptClose()}
                  disabled={isSaving || isConverting}
                  className="min-w-28 rounded-md border-neutral-700 bg-neutral-900 text-neutral-200 hover:bg-neutral-800"
                >
                  Bekor qilish
                </Button>
                {canEditLead ? (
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
                ) : null}
                {canConvertLead ? (
                  <Button
                    type="button"
                    onClick={handleConvert}
                    disabled={isSaving || isConverting || !selectedPipelineId || !selectedStageId || persistedStatus === 'CONVERTED'}
                    className="min-w-40 rounded-md bg-neutral-100 text-neutral-950 hover:bg-white"
                  >
                    {isConverting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 size={16} className="mr-2" />}
                    Bitimga o'tkazish
                  </Button>
                ) : null}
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
                    <label htmlFor="lead-first-name" className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">Ism</label>
                    <Input
                      id="lead-first-name"
                      readOnly={!canEditLead}
                      value={lead?.firstName || ''}
                      onChange={(e) => lead && setLead({...lead, firstName: e.target.value})}
                      placeholder={lead?.contact?.name ? `Mijozda: ${lead.contact.name}` : undefined}
                      className="h-9 rounded-md border-neutral-700 bg-neutral-950 text-sm text-neutral-100"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="lead-last-name" className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">Familiya</label>
                    <Input
                      id="lead-last-name"
                      readOnly={!canEditLead}
                      value={lead?.lastName || ''} 
                      onChange={(e) => lead && setLead({...lead, lastName: e.target.value})}
                      className="h-9 rounded-md border-neutral-700 bg-neutral-950 text-sm text-neutral-100"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="lead-phone" className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">Telefon</label>
                    <Input
                      id="lead-phone"
                      readOnly={!canEditLead}
                      value={lead?.phone || ''}
                      onChange={(e) => lead && setLead({...lead, phone: e.target.value})}
                      placeholder={lead?.contact?.phone ? `Mijozda: ${lead.contact.phone}` : undefined}
                      className="h-9 rounded-md border-neutral-700 bg-neutral-950 text-sm text-neutral-100"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="lead-username" className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">{usernameLabel}</label>
                    <Input
                      id="lead-username"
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
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="min-w-0 space-y-1">
                    <label htmlFor="lead-status" className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">Holati</label>
                    <Select
                      value={currentStageId}
                      onValueChange={(val) => lead && setLead({ ...lead, status: val })}
                      disabled={!canEditLead}
                    >
                      <SelectTrigger id="lead-status" className="h-9 rounded-md border-neutral-700 bg-neutral-950 text-sm text-neutral-100">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {leadStages
                          // "Bitimga o'tdi" ga faqat "Bitimga o'tkazish" amali orqali o'tiladi.
                          .filter((stage) => !stage.isConversion || stage.id === persistedStageId)
                          .map((stage) => (
                            <SelectItem key={stage.id} value={stage.id}>
                              {stage.name}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="min-w-0 space-y-1">
                    <label htmlFor="lead-service-type" className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">Xizmat yo'nalishi</label>
                    <Select
                      value={serviceTypeId || undefined}
                      disabled={!canEditLead}
                      onValueChange={(value) => {
                        setServiceTypeId(value)
                        setIsServiceTypePicked(true)
                        setUniversityId('')
                        setFacultyId('')
                        setProgramDegree('')
                        setProgramId('')
                      }}
                    >
                      <SelectTrigger id="lead-service-type" className="h-9 rounded-md border-neutral-700 bg-neutral-950 text-sm text-neutral-100">
                        <SelectValue placeholder="Yo'nalishni tanlang" />
                      </SelectTrigger>
                      <SelectContent>
                        {withSavedOption<ServiceTypeOption>(serviceTypes, lead?.serviceType).map((serviceType) => (
                          <SelectItem key={serviceType.id} value={serviceType.id}>
                            {serviceType.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="min-w-0 space-y-1">
                    <label htmlFor="lead-source" className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">Manba</label>
                    <Input
                      id="lead-source"
                      value={lead?.leadSource?.name || 'Nomaʼlum'}
                      disabled
                      readOnly
                      className="h-9 rounded-md border-neutral-700 bg-neutral-950 text-sm text-neutral-400 disabled:cursor-not-allowed disabled:opacity-100 disabled:text-neutral-500"
                    />
                  </div>
                </div>

                {canEditLead && permissions.leads?.edit_all ? (
                  <div className="space-y-1">
                    <label htmlFor="lead-owner" className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">Mas&apos;ul xodim</label>
                    {/* Mas'ulni olib tashlab bo'lmaydi: tozalansa avvalgi mas'ul qaytadi */}
                    <MemberPicker
                      id="lead-owner"
                      value={selectedOwner}
                      onChange={(member) => setSelectedOwner(member ?? lead?.owner ?? null)}
                      placeholder="Mas'ul belgilanmagan"
                      purpose="lead_owner"
                    />
                  </div>
                ) : null}

                {isUniversityServiceType ? (
                  <div className="grid grid-cols-1 gap-3 rounded-md border border-neutral-800 bg-neutral-950 p-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label htmlFor="lead-university" className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">Universitet</label>
                      <Select
                        value={universityId || undefined}
                        disabled={!canEditLead}
                        onValueChange={(value) => {
                          setUniversityId(value)
                          setFacultyId('')
                          setProgramDegree('')
                          setProgramId('')
                        }}
                      >
                        <SelectTrigger id="lead-university" className="h-9 rounded-md border-neutral-700 bg-neutral-900 text-sm text-neutral-100">
                          <SelectValue placeholder="Universitetni tanlang" />
                        </SelectTrigger>
                        <SelectContent>
                          {withSavedOption(universities, lead?.university).map((university) => (
                            <SelectItem key={university.id} value={university.id}>
                              {university.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="lead-faculty" className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">Fakultet</label>
                      <Select
                        value={facultyId || undefined}
                        onValueChange={(value) => {
                          setFacultyId(value)
                          setProgramId('')
                        }}
                        disabled={!canEditLead || !universityId}
                      >
                        <SelectTrigger id="lead-faculty" className="h-9 rounded-md border-neutral-700 bg-neutral-900 text-sm text-neutral-100">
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
                      <label htmlFor="lead-degree" className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">Daraja</label>
                      <Select
                        value={programDegree || undefined}
                        onValueChange={(value) => {
                          setProgramDegree(value)
                          setProgramId('')
                        }}
                        disabled={!canEditLead || !universityId}
                      >
                        <SelectTrigger id="lead-degree" className="h-9 rounded-md border-neutral-700 bg-neutral-900 text-sm text-neutral-100">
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
                      <label htmlFor="lead-program" className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">Dastur</label>
                      <Select
                        value={programId || undefined}
                        onValueChange={(value) => {
                          setProgramId(value)
                        }}
                        disabled={!canEditLead || !universityId || programsByDegree.length === 0}
                      >
                        <SelectTrigger id="lead-program" className="h-9 rounded-md border-neutral-700 bg-neutral-900 text-sm text-neutral-100">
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
                    <label htmlFor={`lead-field-${field.id}`} className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">
                      {field.label}
                      {field.required ? <span className="ml-1 text-destructive">*</span> : null}
                    </label>
                    <CustomFieldValueInput
                      id={`lead-field-${field.id}`}
                      field={field}
                      value={customFieldValues[field.id]}
                      disabled={isSaving || !canEditLead}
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
          {webformEntries.length > 0 && (() => {
            // Javob maxsus maydonga saqlanmagan bo'lsa (bo'sh maydon), u faqat shu blokda ko'rinadi
            const storedValues = parseCustomFieldFormValues(lead?.customFields)
            const shownCustomFieldKeys = new Set(
              customFieldDefinitions.filter((f) => hasFilledCustomFieldValue(storedValues[f.id])).map((f) => f.key)
            )
            const extraEntries = webformEntries.filter((entry) => !shownCustomFieldKeys.has(entry.key))
            if (extraEntries.length === 0) return null
            return (
              <div className="space-y-3 rounded-md border border-neutral-800 bg-neutral-900 p-4 shadow-sm">
                <h3 className="border-b border-neutral-800 pb-2 text-xs font-bold uppercase tracking-wide text-neutral-200">
                  Forma ma'lumotlari
                </h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {extraEntries.map((entry) => (
                    <div key={entry.key} className="space-y-0.5">
                      <p className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">{entry.label}</p>
                      <p className="whitespace-pre-wrap break-words rounded-md border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-sm text-neutral-200">
                        {entry.value}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )
          })()}

          {canConvertLead ? (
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
                <label htmlFor="lead-deal-pipeline" className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">Voronka</label>
                <Select value={selectedPipelineId} onValueChange={(val) => {
                  setSelectedPipelineId(val)
                  const pipe = pipelines.find(p => p.id === val)
                  if (pipe?.stages && pipe.stages.length > 0) setSelectedStageId(pipe.stages[0].id)
                }}>
                <SelectTrigger id="lead-deal-pipeline" className="h-9 rounded-md border-neutral-700 bg-neutral-950 text-sm text-neutral-100">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {pipelines.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <label htmlFor="lead-deal-owner" className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">Mas'ul sotuvchi</label>
                <MemberPicker
                  id="lead-deal-owner"
                  value={selectedDealOwnerId ? { id: selectedDealOwnerId, name: null } : null}
                  onChange={(member) => setSelectedDealOwnerId(member?.id || '')}
                  placeholder="Bo'sh qoldirilsa lid mas'uli yoki siz tanlanasiz"
                  purpose="deal_owner"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="lead-deal-stage" className="text-[10px] font-bold text-neutral-500 dark:text-neutral-400 uppercase">Bosqich</label>
                <Select value={selectedStageId} onValueChange={setSelectedStageId}>
                  <SelectTrigger id="lead-deal-stage" className="h-9 rounded-md border-neutral-700 bg-neutral-950 text-sm text-neutral-100">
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
          ) : null}

          </>
        </RecordProfileModalShell>
      </DialogContent>
    </Dialog>
  )
}
