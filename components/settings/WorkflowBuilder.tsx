'use client'

import { useId, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import useSWR, { mutate } from 'swr'
import {
  Plus,
  Trash2,
  Settings,
  Loader2,
  Save,
  Zap,
  Mail,
  Bell,
  Clock,
  GitBranch,
  User,
  MessageSquare,
  X,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  Webhook,
  ClipboardCheck,
  FileSignature,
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
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { api } from '@/lib/client/api'
import { STATUS_CONFIG as VISA_STATUS_CONFIG } from '@/components/applications/VisaTracker'
import { TASK_TYPE_LABELS } from '@/components/tasks/constants'
import { useAttemptClose } from '@/components/shared/use-attempt-close'
import { useConfirmDialog } from '@/components/ui/confirm-dialog'
import { MemberPicker } from '@/components/ui/MemberPicker'
import { useWorkspaceSettings } from '@/lib/client/hooks/use-workspace-settings'
import { DEAL_PRIORITY_LABELS } from '@/lib/constants'
import { APPLICATION_WORKFLOW_STAGE_DEFINITIONS } from '@/lib/shared/application-workflow'
import { getDynamicFieldPrefix, getWorkflowFields } from '@/lib/shared/workflow-fields'
import { MoneyField } from '@/components/deals/automation/advancedAutomationFieldUtils'
import { getBranchNodeId, synchronizeNextNodes } from '@/lib/shared/workflow-graph'
import { createDraftId } from './sales-scripts/types'
import { WorkflowExecutionPanel } from './workflows/WorkflowExecutionPanel'
import { fetchWithNetworkError } from '@/lib/client/error-handling'

interface WorkflowListResponse {
  workflows: Workflow[]
}

interface ErrorPayload {
  error?: string
}

async function fetchWorkflowList(url: string): Promise<WorkflowListResponse> {
  const response = await fetchWithNetworkError(url)
  if (!response.ok) {
    const payload = (await response.json().catch(() => ({ error: "Jarayonlar yuklanmadi" }))) as ErrorPayload
    throw new Error(payload.error || "Jarayonlar yuklanmadi")
  }

  return (await response.json()) as WorkflowListResponse
}

type TriggerType = (typeof TRIGGER_TYPES)[number]['value']
type WorkflowNodeType = (typeof NODE_TYPES)[number]['value']

interface WorkflowNode {
  id: string
  type: WorkflowNodeType
  config: JsonObject
  position: { x: number; y: number }
  nextNodes: string[]
}

interface Workflow {
  id: string
  name: string
  description: string | null
  trigger: { type: TriggerType; config?: JsonObject }
  isActive: boolean
  nodes: WorkflowNode[]
  executionCount?: number
}

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue }
type JsonObject = { [key: string]: JsonValue }

const TRIGGER_TYPES = [
  { value: 'deal_created', label: 'Bitim yaratilganda', icon: Zap },
  { value: 'deal_stage_changed', label: 'Bitim bosqichi o\'zgarganda', icon: GitBranch },
  { value: 'lead_created', label: 'Lid qo\'shilganda', icon: User },
  { value: 'application_status_changed', label: 'Ariza (hujjat) statusi o\'zgarganda', icon: GitBranch },
  { value: 'visa_status_changed', label: 'Viza statusi o\'zgarganda', icon: GitBranch },
  { value: 'deadline_approaching', label: 'Ariza muddati yaqinlashganda', icon: Clock },
] as const

const NODE_TYPES = [
  { value: 'send_email', label: 'Email yuborish', icon: Mail, color: 'bg-orange-500/90' },
  { value: 'send_notification', label: 'Bildirishnoma', icon: Bell, color: 'bg-amber-500/90' },
  { value: 'send_telegram', label: 'Telegram xabar (eskirgan)', icon: MessageSquare, color: 'bg-orange-500/90' },
  { value: 'wait', label: 'Kutish', icon: Clock, color: 'bg-slate-500/90' },
  { value: 'condition', label: 'Shart', icon: GitBranch, color: 'bg-violet-500/90' },
  { value: 'assign_user', label: 'Xodimga biriktirish', icon: User, color: 'bg-emerald-500/90' },
  { value: 'update_status', label: 'Status o\'zgartirish', icon: Settings, color: 'bg-orange-500/90' },
  { value: 'create_task', label: 'Vazifa yaratish', icon: ClipboardCheck, color: 'bg-rose-500/90' },
  { value: 'set_field', label: 'Maydonni o\'zgartirish', icon: Settings, color: 'bg-teal-500/90' },
  { value: 'webhook', label: 'Webhook', icon: Webhook, color: 'bg-indigo-500/90' },
  { value: 'approval', label: 'Tasdiqlash', icon: ClipboardCheck, color: 'bg-lime-500/90' },
  { value: 'request_form', label: 'Forma so\'rash', icon: FileSignature, color: 'bg-fuchsia-500/90' },
] as const

/**
 * Faqat "education" (Ta'lim) moduli yoqilganda ishlaydigan trigger'lar.
 * Server tomoni ham shu ro'yxatni tekshiradi (lib/server/services/workflow/workflow.types.ts).
 */
const EDUCATION_TRIGGER_TYPES: ReadonlySet<TriggerType> = new Set<TriggerType>([
  'application_status_changed',
  'visa_status_changed',
  'deadline_approaching',
])

/**
 * Palitradan yashirilgan (legacy) qadam turlari — executor'da bajaruvchisi yo'q.
 * Mavjud workflow'lardagi shunday qadamlar ko'rsatiladi va saqlanadi, lekin yangisi qo'shilmaydi.
 */
const PALETTE_HIDDEN_NODE_TYPES: ReadonlySet<WorkflowNodeType> = new Set<WorkflowNodeType>(['send_telegram'])
const PALETTE_NODE_TYPES = NODE_TYPES.filter((nodeType) => !PALETTE_HIDDEN_NODE_TYPES.has(nodeType.value))

/** `hidden` variant faqat allaqachon tanlangan bo'lsa ro'yxatda ko'rinadi. */
type StatusOption = { value: string; label: string; hidden?: boolean }

const DEAL_STATUS_OPTIONS: StatusOption[] = [
  { value: 'open', label: 'Ochiq' },
  { value: 'won', label: 'Yutilgan' },
  { value: 'lost', label: "Yo'qotilgan" },
]
const APPLICATION_STATUS_OPTIONS: StatusOption[] = APPLICATION_WORKFLOW_STAGE_DEFINITIONS.map((stage) => ({
  value: stage.status,
  label: stage.name,
}))
const VISA_STATUS_OPTIONS: StatusOption[] = Object.entries(VISA_STATUS_CONFIG).map(([value, config]) => ({
  value,
  label: config.label,
}))
const TASK_TYPE_OPTIONS: StatusOption[] = Object.entries(TASK_TYPE_LABELS).map(([value, label]) => ({ value, label }))
const EMAIL_RECIPIENT_OPTIONS: StatusOption[] = [
  { value: 'client', label: 'Mijoz' },
  { value: 'owner', label: "Mas'ul xodim" },
]
const TARGET_OPTIONS: StatusOption[] = [
  { value: 'owner', label: 'Yozuv egasi' },
  { value: 'org_manager', label: "Bo'lim rahbari" },
  { value: 'user', label: 'Aniq xodim' },
]
/** Odam tanlanadigan qadamlar va tanlov sarlavhasi. */
const TARGET_LABELS: Partial<Record<WorkflowNodeType, string>> = {
  send_notification: 'Kimga',
  create_task: "Mas'ul",
  approval: 'Kim javob beradi',
  request_form: 'Kim javob beradi',
}
const OPERATOR_OPTIONS: StatusOption[] = [
  { value: 'equals', label: 'Teng' },
  { value: 'not_equals', label: 'Teng emas' },
  { value: 'contains', label: "O'z ichiga oladi" },
  { value: 'gt', label: 'Katta' },
  { value: 'lt', label: 'Kichik' },
]
/** Qiymati tayyor ro'yxatdan tanlanadigan maydonlar. */
const FIELD_VALUE_OPTIONS: Readonly<Record<string, StatusOption[]>> = {
  priority: Object.entries(DEAL_PRIORITY_LABELS).map(([value, label]) => ({ value, label })),
  isCompleted: [
    { value: 'true', label: 'Ha' },
    { value: 'false', label: "Yo'q" },
  ],
}
/** Qiymati oddiy matn emas, maxsus maydonda kiritiladigan maydonlar. */
const TYPED_FIELDS: ReadonlySet<string> = new Set(['status', 'valueCents', ...Object.keys(FIELD_VALUE_OPTIONS)])
const DYNAMIC_FIELD_OPTIONS: StatusOption[] = [
  { value: 'payload.', label: "Hodisa ma'lumoti" },
  { value: 'form.', label: 'Forma javobi' },
]

/** Lid bosqichlari (bitim ochadigan konvertatsiya bosqichisiz — uni server ham rad etadi). */
async function fetchLeadStatusOptions(): Promise<StatusOption[]> {
  const { pipelines } = await api.request<{ pipelines: Array<{ id: string; name: string }> }>('/api/pipelines?purpose=leads')
  const [defaultStages, ...pipelineStages] = await Promise.all(
    [null, ...pipelines].map(async (pipeline) => {
      const { stages } = await api.request<{
        stages: Array<{ id: string; name: string; isCustom: boolean; isConversion: boolean }>
      }>(`/api/leads/stages${pipeline ? `?pipelineId=${encodeURIComponent(pipeline.id)}` : ''}`)
      return stages
        .filter((stage) => !stage.isConversion)
        .map((stage) => ({
          value: stage.id,
          label: stage.isCustom && pipeline ? `${stage.name} (${pipeline.name})` : stage.name,
        }))
    })
  )
  const options = new Map(pipelineStages.flat().map((option) => [option.value, option]))
  // Voronkaning o'z bosqichlari bo'lsa, xuddi shu nomli standart bosqich faqat eski qadamda saqlangan bo'lsa ko'rinadi.
  return [
    ...options.values(),
    ...defaultStages
      .filter((option) => !options.has(option.value))
      .map((option) => ({ ...option, hidden: pipelines.length > 0 })),
  ]
}

function changeField(current: JsonValue | undefined, field: string): JsonObject {
  return TYPED_FIELDS.has(field) || TYPED_FIELDS.has(String(current)) ? { field, value: null } : { field }
}

/** Trigger qaysi yozuv ustida ishlashi: status ro'yxati shunga bog'liq. */
function getTriggerEntity(triggerType: TriggerType): 'deal' | 'lead' | 'application' | 'visa' | 'deadline' {
  switch (triggerType) {
    case 'lead_created':
      return 'lead'
    case 'application_status_changed':
      return 'application'
    case 'visa_status_changed':
      return 'visa'
    case 'deadline_approaching':
      return 'deadline'
    default:
      return 'deal'
  }
}

function normalizeWorkflowNodesForSave(nodes: WorkflowNode[]): WorkflowNode[] {
  return synchronizeNextNodes(nodes).map((unordered, index) => {
    // Server qadamlar tartibini (jumladan boshlang'ich qadamni) pozitsiyadan tiklaydi.
    const node = { ...unordered, position: { x: 200, y: (index + 1) * 100 } }
    if (node.type !== 'request_form') {
      return node
    }

    const rawSchema = node.config.formSchema
    if (typeof rawSchema !== 'string') {
      return node
    }

    try {
      return {
        ...node,
        config: {
          ...node.config,
          formSchema: JSON.parse(rawSchema) as JsonValue,
        },
      }
    } catch {
      throw new Error(`${index + 1}-qadam: forma maydonlari noto'g'ri JSON. Uni tuzatib, qayta saqlang`)
    }
  })
}

function moveNode(nodes: WorkflowNode[], nodeId: string, direction: 'up' | 'down'): WorkflowNode[] {
  const currentIndex = nodes.findIndex((node) => node.id === nodeId)
  if (currentIndex === -1) return nodes

  const nextIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1
  if (nextIndex < 0 || nextIndex >= nodes.length) return nodes

  const reordered = [...nodes]
  const [node] = reordered.splice(currentIndex, 1)
  reordered.splice(nextIndex, 0, node)
  return synchronizeNextNodes(reordered)
}

/** Eski qadamlarda faqat xodim ID'si saqlangan, kim ekanligi (targetType) ko'rsatilmagan. */
function getTargetType(config: JsonObject): string {
  return String(config.targetType || (config.userId ? 'user' : 'owner'))
}

function isConfiguredNode(node: WorkflowNode): boolean {
  if (node.type in TARGET_LABELS && getTargetType(node.config) === 'user' && !node.config.userId) {
    return false
  }

  switch (node.type) {
    case 'send_email':
      return typeof node.config.subject === 'string' && node.config.subject.trim().length > 0 &&
        typeof node.config.message === 'string' && node.config.message.trim().length > 0
    case 'send_notification':
      return typeof node.config.title === 'string' && node.config.title.trim().length > 0 &&
        typeof node.config.message === 'string' && node.config.message.trim().length > 0
    case 'send_telegram':
      return typeof node.config.message === 'string' && node.config.message.trim().length > 0
    case 'wait':
      return typeof node.config.minutes === 'number' && node.config.minutes > 0
    case 'assign_user':
      return typeof node.config.userId === 'string' && node.config.userId.trim().length > 0
    case 'update_status':
      return typeof node.config.status === 'string' && node.config.status.trim().length > 0
    case 'condition':
      return typeof node.config.field === 'string' && node.config.field.trim().length > 0 &&
        getDynamicFieldPrefix(node.config.field) !== node.config.field &&
        typeof node.config.operator === 'string' && node.config.operator.trim().length > 0 &&
        node.config.value != null && node.nextNodes.length > 0
    case 'create_task':
      return typeof node.config.title === 'string' && node.config.title.trim().length > 0
    case 'set_field':
      return typeof node.config.field === 'string' && node.config.field.trim().length > 0 &&
        node.config.value != null
    case 'webhook':
      return typeof node.config.url === 'string' && node.config.url.trim().length > 0
    case 'approval':
      return typeof node.config.title === 'string' && node.config.title.trim().length > 0
    case 'request_form':
      return typeof node.config.title === 'string' && node.config.title.trim().length > 0 &&
        (typeof node.config.formSchema === 'string'
          ? node.config.formSchema.trim().length > 0
          : Boolean(node.config.formSchema))
    default:
      return false
  }
}

function getStepLabel(nodes: WorkflowNode[], nodeId: string | null): string | null {
  const index = nodes.findIndex((node) => node.id === nodeId)
  if (index === -1) return null
  const nodeType = NODE_TYPES.find((item) => item.value === nodes[index].type)
  return `${index + 1}. ${nodeType?.label ?? nodes[index].type}`
}

function getNodeFlowLabel(node: WorkflowNode, nodes: WorkflowNode[]): string {
  if (node !== nodes[0] && !nodes.some((item) => item.nextNodes.includes(node.id))) {
    return "bu qadamga hech qaysi qadamdan o'tilmaydi"
  }

  const next = getStepLabel(nodes, getBranchNodeId(node, 0))
  if (node.type !== 'condition' && node.type !== 'approval') {
    return next ? `keyingi: ${next}` : 'yakuniy qadam'
  }

  const alternative = getStepLabel(nodes, getBranchNodeId(node, 1))
  const [yes, no] = node.type === 'condition' ? ['ha', "yo'q"] : ['tasdiqlansa', 'rad etilsa']
  return `${yes} → ${next ?? 'yakunlanadi'} | ${no} → ${alternative ?? 'yakunlanadi'}`
}

const NO_BRANCH = 'none'

function BranchSelect({
  label,
  value,
  node,
  nodes,
  onChange,
}: {
  label: string
  value: JsonValue | undefined
  node: WorkflowNode
  nodes: WorkflowNode[]
  onChange: (nodeId: string | null) => void
}) {
  const id = useId()
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs">{label}</Label>
      <Select
        value={nodes.find((item) => item.id === value)?.id ?? NO_BRANCH}
        onValueChange={(next) => onChange(next === NO_BRANCH ? null : next)}
      >
        <SelectTrigger id={id} className="h-8 text-sm">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NO_BRANCH}>Jarayon yakunlanadi</SelectItem>
          {nodes
            .filter((item) => item.id !== node.id)
            .map((item) => (
              <SelectItem key={item.id} value={item.id}>
                {getStepLabel(nodes, item.id)}
              </SelectItem>
            ))}
        </SelectContent>
      </Select>
    </div>
  )
}

function OptionSelect({
  label,
  value,
  options,
  placeholder,
  onChange,
}: {
  label: string
  value: string
  options: StatusOption[]
  placeholder?: string
  onChange: (value: string) => void
}) {
  const id = useId()
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs">{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} className="h-8 text-sm">
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

/** Maydon nomi qo'lda yozilsa xatosi bilinmaydi (shart doim "yo'q" bo'ladi), shuning uchun ro'yxatdan tanlanadi. */
function FieldSelect({
  nodeType,
  triggerType,
  value,
  onChange,
}: {
  nodeType: 'condition' | 'set_field'
  triggerType: TriggerType
  value: string
  onChange: (field: string) => void
}) {
  const prefix = nodeType === 'condition' ? getDynamicFieldPrefix(value) : null
  const selected = prefix ?? value
  const options = [
    ...Object.entries(getWorkflowFields(nodeType, triggerType))
      .map(([field, label]) => ({ value: field, label }))
      // Status uchun ruxsat etilgan qiymatlar ro'yxati bor alohida qadam mavjud; bu yerda faqat eski qadamlarda ko'rinadi.
      .filter((option) => nodeType === 'condition' || option.value !== 'status' || value === 'status'),
    ...(nodeType === 'condition' ? DYNAMIC_FIELD_OPTIONS : []),
  ]

  return (
    <>
      {options.length > 0 ? (
        <OptionSelect label="Maydon" value={selected} options={options} placeholder="Maydon tanlang" onChange={onChange} />
      ) : (
        <p className="text-xs text-amber-700 dark:text-amber-300">
          Bu hodisa yozuvida shu qadam o&apos;zgartira oladigan maydon yo&apos;q.
          {'status' in getWorkflowFields(nodeType, triggerType) ? ' Status uchun "Status o\'zgartirish" qadami bor.' : null}
        </p>
      )}
      {value && options.length > 0 && !options.some((option) => option.value === selected) ? (
        <p className="text-xs text-destructive">
          Saqlangan maydon (&quot;{value}&quot;) bu yozuv turiga mos emas. Boshqasini tanlang.
        </p>
      ) : null}
      {prefix ? (
        <div className="space-y-1">
          <Label htmlFor="workflow-field-key" className="text-xs">Kalit nomi</Label>
          <Input
            id="workflow-field-key"
            value={value.slice(prefix.length)}
            onChange={(e) => onChange(`${prefix}${e.target.value.trim()}`)}
            placeholder={prefix === 'form.' ? 'comment' : 'toStageId'}
            className="h-8 text-sm"
          />
        </div>
      ) : null}
    </>
  )
}

function StepMemberPicker({
  id,
  config,
  purpose,
  onChange,
}: {
  id?: string
  config: JsonObject
  purpose: 'mentions' | 'deal_owner' | 'lead_owner'
  onChange: (config: JsonObject) => void
}) {
  const { userId, userName } = config
  return (
    <MemberPicker
      // Ro'yxat bir marta yuklanadi: trigger o'zgarsa boshqa ro'yxat kerak.
      key={purpose}
      id={id}
      placeholder="Xodimni tanlang"
      purpose={purpose}
      value={
        typeof userId === 'string' && userId
          ? // Eski qadamlarda faqat qo'lda yozilgan ID saqlangan.
            { id: userId, name: typeof userName === 'string' ? userName : userId }
          : null
      }
      onChange={(member) => onChange({ userId: member?.id ?? null, userName: member?.name ?? null })}
    />
  )
}

interface WorkflowBuilderProps {
  canCreate?: boolean
  canEdit?: boolean
  canDelete?: boolean
}

export default function WorkflowBuilder({ canCreate = true, canEdit = true, canDelete = true }: WorkflowBuilderProps) {
  const { confirmAsync } = useConfirmDialog()
  const { isEnabled: isWorkspaceModuleEnabled } = useWorkspaceSettings()
  const educationEnabled = isWorkspaceModuleEnabled('education')
  const {
    data,
    error,
    isLoading,
    mutate: refreshWorkflows,
  } = useSWR<WorkflowListResponse, Error>('/api/workflows', fetchWorkflowList)
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [editingWorkflow, setEditingWorkflow] = useState<Workflow | null>(null)
  const [saving, setSaving] = useState(false)

  const [form, setForm] = useState({
    name: '',
    description: '',
    triggerType: 'deal_created' as TriggerType,
  })

  const [nodes, setNodes] = useState<WorkflowNode[]>([])
  const [openedContent, setOpenedContent] = useState('')
  const [selectedNode, setSelectedNode] = useState<string | null>(null)
  const stepSettingsRef = useRef<HTMLDivElement>(null)

  // Tor ekranda sozlama ro'yxat ostida ochiladi. Effect emas: tanlangan qadam qayta bosilganda ham ko'rsatilsin.
  // flushSync: kechikkan fokus shu orada ochilgan xodimlar ro'yxatini yopib qo'yardi.
  const openStep = (nodeId: string) => {
    flushSync(() => setSelectedNode(nodeId))
    stepSettingsRef.current?.focus({ preventScroll: true })
    stepSettingsRef.current?.scrollIntoView({ block: 'nearest' })
  }

  const closeStep = () => {
    if (selectedNode) document.getElementById(`workflow-step-${selectedNode}`)?.focus()
    setSelectedNode(null)
  }

  // Forma har ochilishda qayta to'ldiriladi: bekor qilingan yoki oldingi workflow ma'lumoti qolib ketmasin.
  const openDialog = (workflow: Workflow | null) => {
    const content = {
      form: {
        name: workflow?.name ?? '',
        description: workflow?.description ?? '',
        triggerType: workflow?.trigger.type ?? ('deal_created' as const),
      },
      nodes: synchronizeNextNodes(workflow?.nodes ?? []),
    }
    setEditingWorkflow(workflow)
    setForm(content.form)
    setNodes(content.nodes)
    setOpenedContent(JSON.stringify(content))
    setSelectedNode(null)
    setIsDialogOpen(true)
  }

  const attemptClose = useAttemptClose(JSON.stringify({ form, nodes }) !== openedContent, () => setIsDialogOpen(false))

  const triggerEntity = getTriggerEntity(form.triggerType)
  const { data: leadStatusOptions, error: leadStatusError } = useSWR<StatusOption[], Error>(
    isDialogOpen && triggerEntity === 'lead' ? 'workflow-lead-status-options' : null,
    fetchLeadStatusOptions
  )
  const statusOptions: StatusOption[] = {
    deal: DEAL_STATUS_OPTIONS,
    lead: leadStatusOptions ?? [],
    application: APPLICATION_STATUS_OPTIONS,
    visa: VISA_STATUS_OPTIONS,
    deadline: [],
  }[triggerEntity]
  const getStatusOptions = (selected: JsonValue | undefined) =>
    statusOptions.filter((option) => !option.hidden || option.value === selected)

  const changeTrigger = (triggerType: TriggerType) => {
    if (getTriggerEntity(triggerType) !== triggerEntity) {
      // Boshqa turdagi yozuvda eski status mavjud emas.
      setNodes((prev) =>
        prev.map((node) => {
          if (node.type === 'update_status') return { ...node, config: { ...node.config, status: null } }
          if (node.type === 'condition' && node.config.field === 'status') return { ...node, config: { ...node.config, value: null } }
          return node
        })
      )
    }
    setForm({ ...form, triggerType })
  }

  const addNode = (type: WorkflowNodeType) => {
    const newNode: WorkflowNode = {
      id: createDraftId('node'),
      type,
      config: type === 'send_email' ? { recipient: 'client' } : {},
      position: { x: 200, y: nodes.length * 100 + 100 },
      nextNodes: [],
    }
    setNodes((prev) => synchronizeNextNodes([...prev, newNode]))
    openStep(newNode.id)
  }

  const removeNode = (nodeId: string) => {
    setNodes((prev) => synchronizeNextNodes(prev.filter((node) => node.id !== nodeId)))
    if (selectedNode === nodeId) setSelectedNode(null)
  }

  const updateNodeConfig = (nodeId: string, config: JsonObject) => {
    setNodes((prev) =>
      synchronizeNextNodes(
        prev.map((node) =>
          node.id === nodeId ? { ...node, config: { ...node.config, ...config } } : node
        )
      )
    )
  }

  const moveSelectedNode = (nodeId: string, direction: 'up' | 'down') => {
    setNodes((prev) => moveNode(prev, nodeId, direction))
  }

  const handleSave = async () => {
    if (!form.name.trim()) {
      toast.error('Jarayon nomi kiritilishi kerak')
      return
    }
    if (nodes.length === 0) {
      toast.error('Jarayonga kamida bitta qadam qo\'shing')
      return
    }

    setSaving(true)
    try {
      const normalizedNodes = normalizeWorkflowNodesForSave(nodes)
        if (editingWorkflow) {
          await api.request(`/api/workflows?id=${editingWorkflow.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: form.name,
              description: form.description || null,
              // Trigger o'zgarmasa, uning saqlangan sozlamasi (config) ham saqlanib qoladi
              trigger: form.triggerType === editingWorkflow.trigger.type ? editingWorkflow.trigger : { type: form.triggerType },
              nodes: normalizedNodes,
            }),
          })

          toast.success('Jarayon yangilandi')
        } else {
        await api.request('/api/workflows', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: form.name,
            description: form.description || null,
            trigger: { type: form.triggerType },
            nodes: normalizedNodes,
          }),
        })
        toast.success('Jarayon yaratildi')
      }

      mutate('/api/workflows')
      setIsDialogOpen(false)
      setEditingWorkflow(null)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Xatolik yuz berdi')
    } finally {
      setSaving(false)
    }
  }

  const handleToggleActive = async (workflow: Workflow) => {
    try {
      await api.request(`/api/workflows?id=${workflow.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !workflow.isActive }),
      })
      mutate('/api/workflows')
      toast.success(workflow.isActive ? "Jarayon to'xtatildi" : 'Jarayon faollashtirildi')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Xatolik yuz berdi')
    }
  }

  const handleDelete = async (id: string) => {
    const confirmed = await confirmAsync({
      title: "Jarayonni o'chirish",
      message: "Jarayonni o'chirishni xohlaysizmi?",
      confirmLabel: "O'chirish",
      cancelLabel: "Bekor qilish",
      variant: "destructive",
    })
    if (!confirmed) return
    try {
      await api.request(`/api/workflows?id=${id}`, { method: 'DELETE' })
      mutate('/api/workflows')
      toast.success('Jarayon o\'chirildi')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Xatolik yuz berdi')
    }
  }

  const workflows: Workflow[] = data?.workflows || []

  // Ta'limga xos trigger'lar faqat modul yoqilganda tanlanadi. Mavjud workflow shunday trigger'ni
  // ishlatsa, tahrirlashda u jimgina boshqasiga almashib ketmasligi uchun ro'yxatda qoldiriladi.
  const triggerOptions = TRIGGER_TYPES.filter(
    (trigger) =>
      educationEnabled || !EDUCATION_TRIGGER_TYPES.has(trigger.value) || trigger.value === form.triggerType
  )
  const isSelectedTriggerUnavailable = !educationEnabled && EDUCATION_TRIGGER_TYPES.has(form.triggerType)

  const selectedNodeData = nodes.find(n => n.id === selectedNode)
  const selectedNodeType = NODE_TYPES.find(t => t.value === selectedNodeData?.type)
  const targetLabel = selectedNodeData ? TARGET_LABELS[selectedNodeData.type] : undefined

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Zap className="w-5 h-5" />
            Jarayonlar konstruktori
          </CardTitle>
          <CardDescription>
            Avtomatik jarayonlar va hodisalarni boshqarish
          </CardDescription>
        </div>
        {canCreate ? (
          <Button onClick={() => openDialog(null)}>
            <Plus className="w-4 h-4 mr-2" />
            Yangi jarayon
          </Button>
        ) : null}
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="w-6 h-6 animate-spin" />
          </div>
        ) : error ? (
          <div className="rounded-lg border border-destructive/20 bg-destructive/5 p-4">
            <p className="font-medium text-neutral-950 dark:text-neutral-50">Jarayonlar yuklanmadi</p>
            <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">{error.message}</p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => void refreshWorkflows()}>
              Qayta urinish
            </Button>
          </div>
        ) : workflows.length === 0 ? (
          <div className="text-center py-8 text-neutral-500 dark:text-neutral-400">
            <Zap className="w-12 h-12 mx-auto mb-4 opacity-20" />
            <p>Jarayonlar topilmadi</p>
            {canCreate ? (
              <p className="text-sm">Yangi jarayon yaratib, ishlarni avtomatlashtirishni boshlang</p>
            ) : null}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-3">
              {workflows.map((workflow) => {
                const TriggerIcon = TRIGGER_TYPES.find(t => t.value === workflow.trigger.type)?.icon || Zap

                return (
                  <div
                    key={workflow.id}
                    className="flex flex-wrap items-center justify-between gap-3 p-4 border rounded-lg hover:bg-neutral-200/50 dark:hover:bg-neutral-800/50"
                  >
                    <div className="flex items-center gap-4">
                      <div
                        className={cn(
                          "flex h-10 w-10 items-center justify-center rounded-full border",
                          workflow.isActive
                            ? "border-emerald-500/30 bg-emerald-500/10"
                            : "border-border bg-neutral-200/60 dark:bg-neutral-800/60"
                        )}
                      >
                        <TriggerIcon className={cn(
                          "w-5 h-5",
                          workflow.isActive ? "text-emerald-600 dark:text-emerald-400" : "text-neutral-500 dark:text-neutral-400"
                        )} />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <p className="font-medium">{workflow.name}</p>
                          <Badge variant={workflow.isActive ? "default" : "secondary"}>
                            {workflow.isActive ? "Faol" : "Nofaol"}
                          </Badge>
                        </div>
                        {workflow.description && (
                          <p className="text-sm text-neutral-500 dark:text-neutral-400">{workflow.description}</p>
                        )}
                        <div className="flex items-center gap-3 mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                          <span>{workflow.nodes?.length || 0} ta qadam</span>
                          <span>•</span>
                          <span>{workflow.executionCount || 0} marta ishga tushirilgan</span>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Switch
                        checked={workflow.isActive}
                        disabled={!canEdit}
                        onCheckedChange={() => handleToggleActive(workflow)}
                        aria-label={`${workflow.name} faolligi`}
                      />
                      {canEdit ? (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => openDialog(workflow)}
                          aria-label="Jarayonni tahrirlash"
                        >
                          <Settings className="w-4 h-4" />
                        </Button>
                      ) : null}
                      {canDelete ? (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => handleDelete(workflow.id)}
                          aria-label="Jarayonni o'chirish"
                        >
                          <Trash2 className="w-4 h-4 text-destructive" />
                        </Button>
                      ) : null}
                    </div>
                  </div>
                )
              })}
            </div>
            <WorkflowExecutionPanel />
          </div>
        )}
      </CardContent>

      <Dialog
        open={isDialogOpen}
        onOpenChange={(open) => {
          if (!open && !saving) void attemptClose()
        }}
      >
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-hidden flex flex-col">
          <DialogHeader>
            <DialogTitle>
              {editingWorkflow ? 'Jarayonni tahrirlash' : 'Yangi jarayon'}
            </DialogTitle>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto">
            <div className="space-y-6">
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="workflow-name">Jarayon nomi *</Label>
                  <Input
                    id="workflow-name"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="Yangi lid kelib tushganda..."
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="workflow-trigger">Boshlanish sababi</Label>
                  <Select value={form.triggerType} onValueChange={changeTrigger}>
                    <SelectTrigger id="workflow-trigger">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {triggerOptions.map(t => (
                        <SelectItem key={t.value} value={t.value}>
                          <div className="flex items-center gap-2">
                            <t.icon className="w-4 h-4" />
                            {t.label}
                          </div>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {isSelectedTriggerUnavailable ? (
                    <p className="text-xs text-amber-700 dark:text-amber-300">
                      Bu sabab &quot;Ta&apos;lim va xorijda o&apos;qish&quot; moduliga tegishli va modul o&apos;chiq
                      bo&apos;lgani uchun ishlamaydi. Sozlamalar → Modullar va lokalizatsiya bo&apos;limidan yoqing yoki
                      boshqasini tanlang.
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="workflow-description">Tavsif</Label>
                <Textarea
                  id="workflow-description"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Bu jarayon nima ish bajaradi?"
                  rows={2}
                />
              </div>

              <div className="border-t pt-4">
                <div className="flex flex-col gap-3 mb-4 md:flex-row md:items-start md:justify-between">
                  <p className="text-base font-medium">Qadamlar</p>
                  <div className="flex flex-wrap gap-2">
                    {PALETTE_NODE_TYPES.map(nodeType => (
                      <Button
                        key={nodeType.value}
                        variant="outline"
                        size="sm"
                        onClick={() => addNode(nodeType.value)}
                      >
                        <nodeType.icon className="w-4 h-4 mr-1" />
                        {nodeType.label}
                      </Button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col gap-4 min-h-[300px] md:flex-row">
                  <div className="min-w-0 flex-1 border rounded-lg p-4 bg-neutral-200/30 dark:bg-neutral-800/30">
                    {nodes.length === 0 ? (
                      <div className="h-full flex items-center justify-center text-neutral-500 dark:text-neutral-400 text-sm">
                        <p>Qadamlar qo'shilmagan. Yuqoridagi tugmalardan birini tanlang.</p>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {nodes.map((node, index) => {
                          const nodeType = NODE_TYPES.find(t => t.value === node.type)
                          const Icon = nodeType?.icon || Settings

                          return (
                            <div key={node.id}>
                              <div
                                className={cn(
                                  "flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-all",
                                  selectedNode === node.id
                                    ? "border-primary bg-primary/5"
                                    : "border-border hover:border-primary/50"
                                )}
                                onClick={() => openStep(node.id)}
                              >
                                <div className={cn("w-8 h-8 rounded flex items-center justify-center text-white", nodeType?.color || 'bg-gray-500')}>
                                  <Icon className="w-4 h-4" />
                                </div>
                                {/* Tugma: qadamni klaviaturadan ham ochish uchun (bosilishi yuqoridagi onClick'ga yetadi) */}
                                <button
                                  type="button"
                                  id={`workflow-step-${node.id}`}
                                  aria-pressed={selectedNode === node.id}
                                  className="min-w-0 flex-1 text-left"
                                >
                                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                    <span className="font-medium text-sm">{getStepLabel(nodes, node.id)}</span>
                                    <Badge variant={isConfiguredNode(node) ? 'secondary' : 'outline'} className="h-5 px-1.5 text-[10px]">
                                      {isConfiguredNode(node) ? 'Tayyor' : "To'ldirilmagan"}
                                    </Badge>
                                  </span>
                                  <span className="block text-xs text-neutral-500 dark:text-neutral-400 truncate">
                                    {getNodeFlowLabel(node, nodes)}
                                  </span>
                                </button>
                                <div className="flex items-center gap-1">
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-6 w-6"
                                    aria-label={`${index + 1}-qadamni yuqoriga ko'chirish`}
                                    disabled={index === 0}
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      moveSelectedNode(node.id, 'up')
                                    }}
                                  >
                                    <ArrowUp className="w-3 h-3" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-6 w-6"
                                    aria-label={`${index + 1}-qadamni pastga ko'chirish`}
                                    disabled={index === nodes.length - 1}
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      moveSelectedNode(node.id, 'down')
                                    }}
                                  >
                                    <ArrowDown className="w-3 h-3" />
                                  </Button>
                                </div>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-6 w-6"
                                  aria-label={`${index + 1}-qadamni olib tashlash`}
                                  onClick={(e) => { e.stopPropagation(); removeNode(node.id) }}
                                >
                                  <X className="w-3 h-3" />
                                </Button>
                              </div>
                              {index < nodes.length - 1 && node.nextNodes.includes(nodes[index + 1].id) && (
                                <div className="flex justify-center py-1">
                                  <ArrowRight className="w-4 h-4 text-neutral-500 dark:text-neutral-400 rotate-90" />
                                </div>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>

                  {selectedNode && selectedNodeData && (
                    <div
                      ref={stepSettingsRef}
                      role="group"
                      aria-labelledby="workflow-step-settings-title"
                      tabIndex={-1}
                      className="w-full shrink-0 border rounded-lg p-4 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:w-64"
                    >
                      <div className="flex items-center justify-between mb-4">
                        <h4 id="workflow-step-settings-title" className="font-medium">{selectedNodeType?.label}</h4>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6"
                          aria-label="Qadam sozlamasini yopish"
                          onClick={closeStep}
                        >
                          <X className="w-3 h-3" />
                        </Button>
                      </div>

                      <div className="space-y-3">
                        {selectedNodeData.type === 'send_email' && (
                          <>
                            <OptionSelect
                              label="Kimga"
                              // Tanlanmagan eski qadam: lidda mijozga, boshqa yozuvlarda mas'ulga yuboriladi.
                              value={String(selectedNodeData.config.recipient || (triggerEntity === 'lead' ? 'client' : 'owner'))}
                              options={EMAIL_RECIPIENT_OPTIONS}
                              onChange={(recipient) => updateNodeConfig(selectedNode, { recipient })}
                            />
                            <div className="space-y-1">
                              <Label htmlFor="workflow-email-subject" className="text-xs">Mavzu</Label>
                              <Input
                                id="workflow-email-subject"
                                value={String(selectedNodeData.config.subject || '')}
                                onChange={(e) => updateNodeConfig(selectedNode, { subject: e.target.value })}
                                placeholder="Email mavzusi"
                                className="h-8 text-sm"
                              />
                            </div>
                            <div className="space-y-1">
                              <Label htmlFor="workflow-email-message" className="text-xs">Matn</Label>
                              <Textarea
                                id="workflow-email-message"
                                value={String(selectedNodeData.config.message || '')}
                                onChange={(e) => updateNodeConfig(selectedNode, { message: e.target.value })}
                                placeholder="Email matni"
                                rows={3}
                                className="text-sm"
                              />
                            </div>
                          </>
                        )}

                        {selectedNodeData.type === 'send_notification' && (
                          <>
                            <div className="space-y-1">
                              <Label htmlFor="workflow-notification-title" className="text-xs">Sarlavha</Label>
                              <Input
                                id="workflow-notification-title"
                                value={String(selectedNodeData.config.title || '')}
                                onChange={(e) => updateNodeConfig(selectedNode, { title: e.target.value })}
                                placeholder="Bildirishnoma sarlavhasi"
                                className="h-8 text-sm"
                              />
                            </div>
                            <div className="space-y-1">
                              <Label htmlFor="workflow-notification-message" className="text-xs">Matn</Label>
                              <Textarea
                                id="workflow-notification-message"
                                value={String(selectedNodeData.config.message || '')}
                                onChange={(e) => updateNodeConfig(selectedNode, { message: e.target.value })}
                                placeholder="Bildirishnoma matni"
                                rows={2}
                                className="text-sm"
                              />
                            </div>
                          </>
                        )}

                        {selectedNodeData.type === 'send_telegram' && (
                          <div className="space-y-1">
                            <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1.5 text-xs text-amber-800 dark:text-amber-200">
                              Bu qadam endi qo&apos;llab-quvvatlanmaydi va bajarilishda o&apos;tkazib yuboriladi.
                              Uning o&apos;rniga &quot;Bildirishnoma&quot; yoki &quot;Email&quot; qadamidan foydalaning.
                            </p>
                            <Label htmlFor="workflow-telegram-message" className="text-xs">Xabar matni</Label>
                            <Textarea
                              id="workflow-telegram-message"
                              value={String(selectedNodeData.config.message || '')}
                              onChange={(e) => updateNodeConfig(selectedNode, { message: e.target.value })}
                              placeholder="Telegram xabari"
                              rows={3}
                              className="text-sm"
                            />
                          </div>
                        )}

                        {selectedNodeData.type === 'wait' && (
                          <div className="space-y-1">
                            <Label htmlFor="workflow-wait-minutes" className="text-xs">Kutish vaqti (daqiqa)</Label>
                            <Input
                              id="workflow-wait-minutes"
                              type="number"
                              value={String(selectedNodeData.config.minutes || '')}
                              onChange={(e) => updateNodeConfig(selectedNode, { minutes: parseInt(e.target.value) || 0 })}
                              placeholder="60"
                              className="h-8 text-sm"
                            />
                          </div>
                        )}

                        {selectedNodeData.type === 'assign_user' && (
                          <div className="space-y-1">
                            <Label htmlFor="workflow-assign-user" className="text-xs">Xodim</Label>
                            <StepMemberPicker
                              id="workflow-assign-user"
                              config={selectedNodeData.config}
                              purpose={triggerEntity === 'lead' ? 'lead_owner' : 'deal_owner'}
                              onChange={(config) => updateNodeConfig(selectedNode, config)}
                            />
                          </div>
                        )}

                        {selectedNodeData.type === 'update_status' && (
                          <div className="space-y-1">
                            <Label htmlFor="workflow-new-status" className="text-xs">Yangi status</Label>
                            {triggerEntity === 'deadline' ? (
                              <p className="text-xs text-amber-700 dark:text-amber-300">
                                Muddatning statusi yo&apos;q, shuning uchun bu yerda status o&apos;zgartirib bo&apos;lmaydi.
                              </p>
                            ) : (
                              <Select
                                value={String(selectedNodeData.config.status || '')}
                                onValueChange={(v) => updateNodeConfig(selectedNode, { status: v })}
                              >
                                <SelectTrigger id="workflow-new-status" className="h-8 text-sm">
                                  <SelectValue placeholder="Status tanlang" />
                                </SelectTrigger>
                                <SelectContent>
                                  {getStatusOptions(selectedNodeData.config.status).map((option) => (
                                    <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            )}
                            {triggerEntity === 'lead' && leadStatusError ? (
                              <p className="text-xs text-destructive">{leadStatusError.message}</p>
                            ) : null}
                            {selectedNodeData.config.status && statusOptions.length > 0 &&
                            !statusOptions.some((option) => option.value === selectedNodeData.config.status) ? (
                              <p className="text-xs text-destructive">
                                Saqlangan status bu yozuv turiga mos emas. Boshqasini tanlang.
                              </p>
                            ) : null}
                          </div>
                        )}

                        {selectedNodeData.type === 'condition' && (
                          <>
                            <FieldSelect
                              nodeType="condition"
                              triggerType={form.triggerType}
                              value={String(selectedNodeData.config.field || '')}
                              onChange={(field) =>
                                updateNodeConfig(selectedNode, changeField(selectedNodeData.config.field, field))
                              }
                            />
                            <OptionSelect
                              label="Taqqoslash"
                              value={String(selectedNodeData.config.operator || '')}
                              options={OPERATOR_OPTIONS}
                              placeholder="Tanlang"
                              onChange={(operator) => updateNodeConfig(selectedNode, { operator })}
                            />
                            {selectedNodeData.config.field === 'status' ? (
                              <OptionSelect
                                label="Qiymat"
                                value={String(selectedNodeData.config.value || '')}
                                options={getStatusOptions(selectedNodeData.config.value)}
                                placeholder="Status tanlang"
                                onChange={(value) => updateNodeConfig(selectedNode, { value })}
                              />
                            ) : FIELD_VALUE_OPTIONS[String(selectedNodeData.config.field)] ? (
                              <OptionSelect
                                label="Qiymat"
                                value={String(selectedNodeData.config.value ?? '')}
                                options={FIELD_VALUE_OPTIONS[String(selectedNodeData.config.field)]}
                                placeholder="Tanlang"
                                onChange={(value) => updateNodeConfig(selectedNode, { value })}
                              />
                            ) : selectedNodeData.config.field === 'valueCents' ? (
                              <MoneyField
                                label="Qiymat"
                                field="value"
                                config={selectedNodeData.config}
                                setConfig={(_, value) => updateNodeConfig(selectedNode, { value: value === '' ? null : value })}
                              />
                            ) : (
                              <div className="space-y-1">
                                <Label htmlFor="workflow-condition-value" className="text-xs">Qiymat</Label>
                                <Input
                                  id="workflow-condition-value"
                                  value={String(selectedNodeData.config.value || '')}
                                  onChange={(e) => updateNodeConfig(selectedNode, { value: e.target.value })}
                                  className="h-8 text-sm"
                                />
                              </div>
                            )}
                            <BranchSelect
                              label="Ha bo'lsa"
                              value={selectedNodeData.config.trueNodeId}
                              node={selectedNodeData}
                              nodes={nodes}
                              onChange={(trueNodeId) => updateNodeConfig(selectedNode, { trueNodeId })}
                            />
                            <BranchSelect
                              label="Yo'q bo'lsa"
                              value={selectedNodeData.config.falseNodeId}
                              node={selectedNodeData}
                              nodes={nodes}
                              onChange={(falseNodeId) => updateNodeConfig(selectedNode, { falseNodeId })}
                            />
                          </>
                        )}

                        {selectedNodeData.type === 'create_task' && (
                          <>
                            <div className="space-y-1">
                              <Label htmlFor="workflow-task-title" className="text-xs">Vazifa sarlavhasi</Label>
                              <Input
                                id="workflow-task-title"
                                value={String(selectedNodeData.config.title || '')}
                                onChange={(e) => updateNodeConfig(selectedNode, { title: e.target.value })}
                                placeholder="Mijozga qayta qo'ng'iroq"
                                className="h-8 text-sm"
                              />
                            </div>
                            <div className="space-y-1">
                              <Label htmlFor="workflow-task-description" className="text-xs">Izoh</Label>
                              <Textarea
                                id="workflow-task-description"
                                value={String(selectedNodeData.config.description || '')}
                                onChange={(e) => updateNodeConfig(selectedNode, { description: e.target.value })}
                                placeholder="Vazifa uchun izoh"
                                rows={2}
                                className="text-sm"
                              />
                            </div>
                            <OptionSelect
                              label="Vazifa turi"
                              value={String(selectedNodeData.config.taskType || 'call')}
                              options={TASK_TYPE_OPTIONS}
                              onChange={(taskType) => updateNodeConfig(selectedNode, { taskType })}
                            />
                            <div className="space-y-1">
                              <Label htmlFor="workflow-task-due" className="text-xs">Muddat (soat, bo&apos;sh bo&apos;lsa 24)</Label>
                              <Input
                                id="workflow-task-due"
                                type="number"
                                min={1}
                                value={String(Number(selectedNodeData.config.dueInMinutes || 0) / 60 || '')}
                                onChange={(e) =>
                                  updateNodeConfig(selectedNode, { dueInMinutes: (parseInt(e.target.value) || 0) * 60 })
                                }
                                placeholder="24"
                                className="h-8 text-sm"
                              />
                            </div>
                          </>
                        )}

                        {selectedNodeData.type === 'set_field' && (
                          <>
                            <FieldSelect
                              nodeType="set_field"
                              triggerType={form.triggerType}
                              value={String(selectedNodeData.config.field || '')}
                              onChange={(field) =>
                                updateNodeConfig(selectedNode, changeField(selectedNodeData.config.field, field))
                              }
                            />
                            {FIELD_VALUE_OPTIONS[String(selectedNodeData.config.field)] ? (
                              <OptionSelect
                                label="Yangi qiymat"
                                value={String(selectedNodeData.config.value ?? '')}
                                options={FIELD_VALUE_OPTIONS[String(selectedNodeData.config.field)]}
                                placeholder="Tanlang"
                                onChange={(value) => updateNodeConfig(selectedNode, { value })}
                              />
                            ) : (
                              <div className="space-y-1">
                                <Label htmlFor="workflow-field-value" className="text-xs">Yangi qiymat</Label>
                                <Input
                                  id="workflow-field-value"
                                  value={String(selectedNodeData.config.value || '')}
                                  onChange={(e) => updateNodeConfig(selectedNode, { value: e.target.value })}
                                  className="h-8 text-sm"
                                />
                              </div>
                            )}
                          </>
                        )}

                        {selectedNodeData.type === 'webhook' && (
                          <div className="space-y-1">
                            <Label htmlFor="workflow-webhook-url" className="text-xs">Webhook URL</Label>
                            <Input
                              id="workflow-webhook-url"
                              value={String(selectedNodeData.config.url || '')}
                              onChange={(e) => updateNodeConfig(selectedNode, { url: e.target.value })}
                              placeholder="https://example.com/webhook"
                              className="h-8 text-sm"
                            />
                          </div>
                        )}

                        {selectedNodeData.type === 'approval' && (
                          <>
                            <div className="space-y-1">
                              <Label htmlFor="workflow-approval-title" className="text-xs">Sarlavha</Label>
                              <Input
                                id="workflow-approval-title"
                                value={String(selectedNodeData.config.title || '')}
                                onChange={(e) => updateNodeConfig(selectedNode, { title: e.target.value })}
                                placeholder="Tasdiq talab qilinadi"
                                className="h-8 text-sm"
                              />
                            </div>
                            <BranchSelect
                              label="Rad etilsa"
                              value={selectedNodeData.config.rejectNodeId}
                              node={selectedNodeData}
                              nodes={nodes}
                              onChange={(rejectNodeId) => updateNodeConfig(selectedNode, { rejectNodeId })}
                            />
                          </>
                        )}

                        {selectedNodeData.type === 'request_form' && (
                          <>
                            <div className="space-y-1">
                              <Label htmlFor="workflow-form-title" className="text-xs">Sarlavha</Label>
                              <Input
                                id="workflow-form-title"
                                value={String(selectedNodeData.config.title || '')}
                                onChange={(e) => updateNodeConfig(selectedNode, { title: e.target.value })}
                                placeholder="Forma to'ldirish"
                                className="h-8 text-sm"
                              />
                            </div>
                            <div className="space-y-1">
                              <Label htmlFor="workflow-form-schema" className="text-xs">Forma maydonlari (JSON ko&apos;rinishida)</Label>
                              <Textarea
                                id="workflow-form-schema"
                                value={
                                  typeof selectedNodeData.config.formSchema === 'string'
                                    ? selectedNodeData.config.formSchema
                                    : JSON.stringify(selectedNodeData.config.formSchema || {}, null, 2)
                                }
                                onChange={(e) => updateNodeConfig(selectedNode, { formSchema: e.target.value })}
                                placeholder='{"fields":[{"key":"comment","label":"Izoh"}]}'
                                rows={4}
                                className="text-sm"
                              />
                            </div>
                          </>
                        )}

                        {targetLabel && (
                          <div className="space-y-1">
                            <OptionSelect
                              label={targetLabel}
                              value={getTargetType(selectedNodeData.config)}
                              options={TARGET_OPTIONS}
                              onChange={(targetType) =>
                                updateNodeConfig(selectedNode, { targetType, userId: null, userName: null })
                              }
                            />
                            {getTargetType(selectedNodeData.config) === 'user' ? (
                              <StepMemberPicker
                                config={selectedNodeData.config}
                                purpose="mentions"
                                onChange={(config) => updateNodeConfig(selectedNode, config)}
                              />
                            ) : null}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          <DialogFooter className="border-t pt-4">
            <Button variant="outline" onClick={() => void attemptClose()} disabled={saving}>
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
  )
}
