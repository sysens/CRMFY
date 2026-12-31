'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, Pencil, Plus, RefreshCw, Save, Trash, ToggleLeft, ToggleRight, X } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { MemberPicker } from '@/components/ui/MemberPicker'

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Checkbox } from "@/components/ui/checkbox"
import { Textarea } from "@/components/ui/textarea"
import { useConfirmDialog } from "@/components/ui/confirm-dialog"
import { describeRuleError } from "@/components/deals/automation/api"
import { LEAD_SAFE_ACTION_TYPES } from "@/components/deals/automation/automationEntityContext"
import { ACTION_TYPES, CHANGE_FIELDS } from "@/components/deals/automation/automationLabels"
import { fetchWithNetworkError } from "@/lib/client/error-handling"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"
import { AUTOMATION_CHANNEL_LABELS, DEAL_STATUS_LABELS } from "@/lib/constants"
import { parseMoneyInputToCents, UZ_NUMBER_LOCALE } from "@/lib/currency"
import { isValidPhoneInput } from "@/lib/shared/phone"
import { useUnsavedChanges } from "./unsaved-changes"

const TRIGGER_TYPES = [
  { value: 'stage_entry', label: 'Bosqichga kirish' },
  { value: 'lead_created', label: 'Lid yaratilganda' },
  { value: 'message_received', label: 'Xabar kelganda' },
  { value: 'time_based', label: 'Vaqtga asoslangan (bosqichdan keyin)' },
] as const

const TASK_TYPES = [
  { value: 'call', label: 'Qo\'ng\'iroq' },
  { value: 'meet', label: 'Uchrashuv' },
  { value: 'message', label: 'Xabar' },
  { value: 'email', label: 'Email' },
] as const

interface Stage {
  id: string
  name: string
  pipelineId: string
}

interface Pipeline {
  id: string
  name: string
  entityType?: string
  stages: Stage[]
}

interface OrgUnitOption {
  id: string
  name: string
  type: string
}

interface ActionConfig {
  tag?: string
  userId?: string
  roleName?: string
  orgUnitId?: string
  requireOnline?: boolean
  taskType?: string
  dueInMinutes?: number
  ownerId?: string
  field?: string
  value?: string
  stageId?: string
  taskId?: string
  to?: string
  subject?: string
  body?: string
  phone?: string
  url?: string
  secret?: string
  type?: string
  title?: string
  recipientId?: string
  message?: string
  delayMinutes?: number
  onlyAutomationTasks?: boolean
}

interface AutomationAction {
  id: string
  type: (typeof ACTION_TYPES)[number]['value']
  configJson: ActionConfig
  order: number
}

interface TriggerConfig {
  stageId?: string
  pipelineId?: string
  afterMinutes?: number
  channel?: string
  conversationId?: string
}

interface AutomationRule {
  id: string
  name?: string | null
  kind?: string
  pipelineId: string | null
  stageId: string | null
  triggerType: (typeof TRIGGER_TYPES)[number]['value']
  triggerConfigJson: TriggerConfig
  enabled: boolean
  actions: AutomationAction[]
  pipeline?: { id: string; name: string } | null
  stage?: { id: string; name: string } | null
}

type ActionDraft = {
  type: (typeof ACTION_TYPES)[number]['value']
  config: Record<string, string | number | boolean | undefined>
}

type TriggerValues = {
  stageEntryStageId: string
  leadCreatedPipelineId: string
  leadCreatedStageId: string
  messageChannel: string
  messageConversationId: string
  timeStageId: string
  timeAfterMinutes: number
}

interface RuleDraft {
  triggerType: AutomationRule['triggerType']
  enabled: boolean
  triggerValues: TriggerValues
  actions: ActionDraft[]
}

interface PipelinesResponse {
  pipelines?: Pipeline[]
}

interface MembersResponse {
  members?: Array<{ user: { id: string; name: string | null } }>
}

interface RulesResponse {
  error?: string
}

interface OrgStructureResponse {
  flatUnits?: OrgUnitOption[]
}

interface RuleResponse {
  error?: string
  issues?: Record<string, string[]>
}

const defaultTriggerValues: TriggerValues = {
  stageEntryStageId: '',
  leadCreatedPipelineId: '',
  leadCreatedStageId: '',
  messageChannel: '',
  messageConversationId: '',
  timeStageId: '',
  timeAfterMinutes: 60,
}

const defaultAction = (): ActionDraft => ({ type: 'add_tag', config: { tag: '' } })
const emptyDraft = (): RuleDraft => ({
  triggerType: 'stage_entry',
  enabled: true,
  triggerValues: defaultTriggerValues,
  actions: [defaultAction()],
})
const normalizeOptionalSelectValue = (value: string) => (value && value !== 'any' ? value : undefined)

/** Forma ko'rsata oladigan sozlamalar. Boshqa sozlamasi ham bor robot voronkada tahrirlanadi: bu yerda uning bir qismi ko'rinmay qolardi */
const TRIGGER_FIELDS: Record<RuleDraft['triggerType'], string[]> = {
  stage_entry: ['stageId'],
  lead_created: ['pipelineId', 'stageId'],
  message_received: ['channel', 'conversationId'],
  time_based: ['stageId', 'afterMinutes'],
}
const ACTION_FIELDS: Record<ActionDraft['type'], string[]> = {
  create_task: ['type', 'title', 'ownerId', 'dueInMinutes'],
  add_tag: ['tag'],
  remove_tag: ['tag'],
  assign_user: ['userId'],
  assign_round_robin_online: ['roleName', 'orgUnitId', 'requireOnline'],
  change_field: ['field', 'value'],
  complete_deal_tasks: ['onlyAutomationTasks'],
  complete_task: ['taskId'],
  send_email: ['to', 'subject', 'body'],
  send_webhook: ['url', 'secret'],
  send_sms: ['phone', 'body'],
  send_notification: ['recipientId', 'title', 'message'],
  wait_delay: ['delayMinutes'],
}

const hasOnlyFields = (config: object | null, fields: string[] | undefined) =>
  fields !== undefined && Object.keys(config ?? {}).every((key) => fields.includes(key))

const isEditableHere = (rule: AutomationRule) =>
  rule.kind !== 'trigger' &&
  (rule.triggerType !== 'message_received' || !(rule.pipelineId || rule.stageId)) &&
  hasOnlyFields(rule.triggerConfigJson, TRIGGER_FIELDS[rule.triggerType]) &&
  rule.actions.every((action) => hasOnlyFields(action.configJson, ACTION_FIELDS[action.type]))

const buildTriggerConfig = (rule: RuleDraft): TriggerConfig => {
  const tv = rule.triggerValues
  switch (rule.triggerType) {
    case 'stage_entry':
      return { stageId: tv.stageEntryStageId }
    case 'lead_created':
      return {
        pipelineId: normalizeOptionalSelectValue(tv.leadCreatedPipelineId),
        stageId: normalizeOptionalSelectValue(tv.leadCreatedStageId),
      }
    case 'message_received':
      return {
        channel: normalizeOptionalSelectValue(tv.messageChannel),
        conversationId: tv.messageConversationId || undefined,
      }
    case 'time_based':
      return { stageId: tv.timeStageId, afterMinutes: tv.timeAfterMinutes || 0 }
    default:
      return {}
  }
}

const toRuleDraft = (rule: AutomationRule): RuleDraft => {
  const trigger = rule.triggerConfigJson ?? {}
  const stageId = trigger.stageId ?? rule.stageId ?? ''
  const knownChannel = trigger.channel?.trim().toLowerCase() ?? ''
  return {
    triggerType: rule.triggerType,
    enabled: rule.enabled,
    triggerValues: {
      ...defaultTriggerValues,
      ...(rule.triggerType === 'stage_entry' ? { stageEntryStageId: stageId } : {}),
      ...(rule.triggerType === 'lead_created' ? { leadCreatedPipelineId: trigger.pipelineId ?? rule.pipelineId ?? '', leadCreatedStageId: stageId } : {}),
      ...(rule.triggerType === 'message_received'
        ? {
            messageChannel: AUTOMATION_CHANNEL_LABELS[knownChannel] ? knownChannel : trigger.channel ?? '',
            messageConversationId: trigger.conversationId ?? '',
          }
        : {}),
      ...(rule.triggerType === 'time_based' ? { timeStageId: stageId, timeAfterMinutes: trigger.afterMinutes ?? 0 } : {}),
    },
    actions: rule.actions.map(({ type, configJson }) => ({
      type,
      config: {
        ...configJson,
        ...(type === 'create_task' ? { taskType: configJson?.type } : {}),
        ...(type === 'send_notification' ? { subject: configJson?.title } : {}),
        // Sent/tiyinda saqlangan narx formada asosiy valyutada ko'rsatiladi
        ...(type === 'change_field' && configJson?.field === 'valueCents' ? { value: String(Number(configJson.value) / 100) } : {}),
      },
    })),
  }
}

interface AutomationsSettingsProps {
  canCreate?: boolean
  canEdit?: boolean
  canDelete?: boolean
}

const AutomationsSettings = ({ canCreate = true, canEdit = true, canDelete = true }: AutomationsSettingsProps) => {
  const { confirmAsync } = useConfirmDialog()
  const [pipelines, setPipelines] = useState<Pipeline[]>([])
  const [orgUnits, setOrgUnits] = useState<OrgUnitOption[]>([])
  const [rules, setRules] = useState<AutomationRule[]>([])

  const [loading, setLoading] = useState(true)
  // Boshidan true: sahifa ochilishi bilan birinchi yuklash ketadi
  const [refreshing, setRefreshing] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [memberNames, setMemberNames] = useState<ReadonlyMap<string, string>>(new Map())

  const [newRule, setNewRule] = useState<RuleDraft>(emptyDraft)
  const [editingRule, setEditingRule] = useState<AutomationRule | null>(null)
  // Alohida: forma tuzatilganda uning xatosi yo'qoladi, yuklash xatosi esa qoladi
  const [formError, setFormError] = useState<string | null>(null)
  const formTitleRef = useRef<HTMLHeadingElement>(null)

  const [creating, setCreating] = useState(false)
  const [togglingId, setTogglingId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const allStages = useMemo(
    () =>
      pipelines.flatMap((p) =>
        p.stages.map((s) => ({ ...s, pipelineId: p.id, pipelineName: p.name, entityType: p.entityType ?? 'deals' }))
      ),
    [pipelines]
  )

  const fetchInitial = useCallback(() =>
    Promise.all([
      fetchWithNetworkError('/api/pipelines'),
      fetchWithNetworkError('/api/automations/rules'),
      fetchWithNetworkError('/api/org-structure'),
      fetchWithNetworkError('/api/settings/workspace/members?purpose=mentions'),
    ]).then(async ([pipelinesRes, rulesRes, orgUnitsRes, membersRes]) => {
      const pipelinesBody: PipelinesResponse = await pipelinesRes.json().catch(() => ({}))
      const rulesBody = await rulesRes.json().catch(() => []) as AutomationRule[] | RulesResponse
      const orgUnitsBody: OrgStructureResponse = await orgUnitsRes.json().catch(() => ({}))
      const membersBody: MembersResponse = await membersRes.json().catch(() => ({}))
      if (!rulesRes.ok) throw new Error(describeRuleError(rulesBody as RulesResponse, "Avtomatizatsiya qoidalarini yuklab bo'lmadi"))
      setRules(rulesBody as AutomationRule[])
      // Voronka va bo'limlar faqat yangi qoida formasiga kerak: ularga ruxsat bo'lmasa ham qoidalar ko'rinadi.
      setPipelines(pipelinesBody.pipelines || [])
      setOrgUnits((orgUnitsBody.flatUnits || []).filter((unit) => unit.type === 'DEPARTMENT'))
      setMemberNames(new Map((membersBody.members || []).map(({ user }) => [user.id, user.name || 'Nomsiz'])))
      if (!pipelinesRes.ok && canCreate) {
        setError("Voronkalar yuklanmadi, shuning uchun yangi qoidaga bosqich tanlab bo'lmaydi")
      }
    }).catch((err: unknown) => {
      setError(err instanceof Error ? err.message : "Avtomatizatsiyalarni yuklab bo'lmadi")
    }).finally(() => {
      setLoading(false)
      setRefreshing(false)
    }), [canCreate])

  const loadInitial = () => {
    setRefreshing(true)
    setError(null)
    return fetchInitial()
  }

  useEffect(() => {
    void fetchInitial()
  }, [fetchInitial])

  const editingRuleId = editingRule?.id
  useEffect(() => {
    // Forma ro'yxatdan ancha yuqorida: fokus sahifani ham unga suradi
    if (editingRuleId) formTitleRef.current?.focus()
  }, [editingRuleId])

  const triggerConfig = buildTriggerConfig(newRule)
  const scopeStage = allStages.find((item) => item.id === triggerConfig.stageId)
  const isLeadScope =
    (scopeStage?.entityType ?? pipelines.find((item) => item.id === triggerConfig.pipelineId)?.entityType) === 'leads'

  const changeRule = (updater: (prev: RuleDraft) => RuleDraft) => {
    setFormError(null)
    setNewRule(updater)
  }

  const resetForm = () => {
    setFormError(null)
    setEditingRule(null)
    setNewRule(emptyDraft())
  }

  const hasUnsavedRule = JSON.stringify(newRule) !== JSON.stringify(editingRule ? toRuleDraft(editingRule) : emptyDraft())
  useUnsavedChanges(hasUnsavedRule)
  const confirmDiscard = () =>
    confirmAsync({
      title: "Saqlanmagan o'zgarishlar",
      message: "Formaga kiritilgan ma'lumotlar yo'qoladi. Davom etasizmi?",
      confirmLabel: "Davom etish",
      cancelLabel: "Qolish",
    })

  const cancelEditing = async () => {
    if (hasUnsavedRule && !(await confirmDiscard())) return
    resetForm()
  }

  const startEditing = async (rule: AutomationRule) => {
    if (hasUnsavedRule && !(await confirmDiscard())) return
    setFormError(null)
    setEditingRule(rule)
    setNewRule(toRuleDraft(rule))
  }

  const addAction = () => {
    // Teg lid voronkasida ishlamaydi
    changeRule((prev) => ({ ...prev, actions: [...prev.actions, isLeadScope ? { type: 'create_task', config: {} } : defaultAction()] }))
  }

  const updateAction = (index: number, updater: (draft: ActionDraft) => ActionDraft) => {
    changeRule((prev) => {
      const next = [...prev.actions]
      next[index] = updater(next[index])
      return { ...prev, actions: next }
    })
  }

  const removeAction = (index: number) => {
    changeRule((prev) => ({ ...prev, actions: prev.actions.filter((_, i) => i !== index) }))
  }

  const serializeAction = (action: ActionDraft, index: number) => {
    switch (action.type) {
      case 'create_task':
        return {
          type: action.type,
          configJson: {
            type: action.config.taskType || 'call',
            title: String(action.config.title || '').trim() || undefined,
            dueInMinutes: action.config.dueInMinutes ? Number(action.config.dueInMinutes) : undefined,
            ownerId: action.config.ownerId || undefined,
          },
          order: index,
        }
      case 'add_tag':
      case 'remove_tag':
        return { type: action.type, configJson: { tag: action.config.tag || '' }, order: index }
      case 'assign_user':
        return { type: action.type, configJson: { userId: action.config.userId || '' }, order: index }
      case 'assign_round_robin_online':
        return {
          type: action.type,
          configJson: {
            roleName: action.config.roleName || 'Operator',
            orgUnitId: normalizeOptionalSelectValue(String(action.config.orgUnitId || '')),
            requireOnline: action.config.requireOnline !== false,
          },
          order: index,
        }
      case 'change_field':
        return {
          type: action.type,
          configJson: {
            field: action.config.field || 'ownerId',
            value:
              action.config.field === 'valueCents'
                // Maydon asosiy valyutada kiritiladi, bitim esa sent/tiyinda saqlanadi
                ? parseMoneyInputToCents(String(action.config.value ?? ''))
                : action.config.value || action.config.stageId || '',
          },
          order: index,
        }
      case 'complete_deal_tasks':
        return { type: action.type, configJson: { onlyAutomationTasks: action.config.onlyAutomationTasks !== false }, order: index }
      case 'complete_task':
        return { type: action.type, configJson: { taskId: action.config.taskId || '' }, order: index }
      case 'send_email':
        return {
          type: action.type,
          configJson: {
            to: action.config.to || undefined,
            subject: action.config.subject || undefined,
            body: action.config.body || '',
          },
          order: index,
        }
      case 'send_webhook':
        return {
          type: action.type,
          configJson: {
            url: action.config.url || '',
            secret: action.config.secret || undefined,
          },
          order: index,
        }
      case 'send_sms':
        return {
          type: action.type,
          configJson: {
            phone: action.config.phone || undefined,
            body: action.config.body || '',
          },
          order: index,
        }
      case 'send_notification':
        return {
          type: action.type,
          configJson: {
            recipientId: action.config.recipientId || undefined,
            title: action.config.subject || '',
            message: action.config.message || '',
          },
          order: index,
        }
      case 'wait_delay':
        return {
          type: action.type,
          configJson: {
            delayMinutes: action.config.delayMinutes ? Number(action.config.delayMinutes) : 0,
          },
          order: index,
        }
      default:
        return { type: action.type, configJson: {}, order: index }
    }
  }

  const handleSaveRule = async () => {
    setCreating(true)
    setFormError(null)
    try {
      if (newRule.triggerType === 'stage_entry' && !triggerConfig.stageId) throw new Error('Bosqichni tanlang')
      if (newRule.triggerType === 'time_based' && (!triggerConfig.stageId || !triggerConfig.afterMinutes)) throw new Error('Bosqich va kutish vaqtini kiriting')

      if (newRule.actions.length === 0) throw new Error("Kamida bitta amal qo'shing")
      for (const action of newRule.actions) {
        if (isLeadScope && !LEAD_SAFE_ACTION_TYPES.has(action.type)) {
          throw new Error(`Lid voronkasida bu amal ishlamaydi: ${ACTION_TYPES.find((item) => item.value === action.type)?.label}`)
        }
        if ((action.type === 'add_tag' || action.type === 'remove_tag') && !String(action.config.tag || '').trim()) {
          throw new Error('Tegni kiriting')
        }
        if (action.type === 'assign_user' && !String(action.config.userId || '').trim()) {
          throw new Error('Biriktiriladigan xodimni tanlang')
        }
        if (action.type === 'assign_round_robin_online' && !String(action.config.roleName || 'Operator').trim()) {
          throw new Error('Round-robin uchun rol nomi majburiy')
        }
        if (action.type === 'change_field' && (action.config.value === undefined || String(action.config.value).trim() === '')) {
          throw new Error('Maydonning yangi qiymatini kiriting')
        }
        if (action.type === 'change_field' && action.config.field === 'valueCents' && parseMoneyInputToCents(String(action.config.value)) === null) {
          throw new Error("Narxni raqamda kiriting, masalan 1500000")
        }
        if (action.type === 'complete_task' && !String(action.config.taskId || '').trim()) {
          throw new Error('Vazifa ID sini kiriting')
        }
        if (action.type === 'send_email' && !String(action.config.body || '').trim()) {
          throw new Error('Email matni majburiy')
        }
        if (action.type === 'send_webhook' && !String(action.config.url || '').trim()) {
          throw new Error('Webhook URL majburiy')
        }
        if (action.type === 'send_sms' && !String(action.config.body || '').trim()) {
          throw new Error('SMS matni majburiy')
        }
        const phone = action.type === 'send_sms' ? String(action.config.phone || '').trim() : ''
        if (phone && !phone.includes('{{') && !isValidPhoneInput(phone)) {
          throw new Error("Telefon raqamini to'g'ri kiriting, masalan +998901234567")
        }
        if (action.type === 'send_notification') {
          if (!String(action.config.subject || '').trim()) {
            throw new Error('Bildirishnoma sarlavhasi majburiy')
          }
          if (!String(action.config.message || '').trim()) {
            throw new Error('Bildirishnoma matni majburiy')
          }
        }
        if (action.type === 'wait_delay' && Number(action.config.delayMinutes ?? 0) <= 0) {
          throw new Error('Kutish vaqti 0 dan katta bo\'lishi kerak')
        }
      }

      const actionsPayload = newRule.actions.map(serializeAction).filter((a) => a)

      const trigger: { triggerType: string; triggerConfigJson: TriggerConfig; pipelineId?: string | null; stageId?: string | null } = {
        triggerType: newRule.triggerType,
        triggerConfigJson: triggerConfig,
      }
      if (newRule.triggerType !== 'message_received') {
        // Bosqich voronkasi ham yuboriladi: qoida board'dagi robotlar oynasida ko'rinadi, standart lid bosqichi esa usiz saqlanmaydi.
        trigger.pipelineId = triggerConfig.pipelineId ?? scopeStage?.pipelineId
        trigger.stageId = triggerConfig.stageId
      }

      let payload: object = { ...trigger, enabled: newRule.enabled, actions: actionsPayload }
      if (editingRule) {
        // Faqat o'zgargan qism yuboriladi: hamkasb shu orada o'zgartirgani ustidan yozilmasin
        const saved = toRuleDraft(editingRule)
        const isSameTrigger =
          saved.triggerType === newRule.triggerType && JSON.stringify(buildTriggerConfig(saved)) === JSON.stringify(triggerConfig)
        payload = {
          // null - oldingi voronka yoki bosqich olib tashlandi
          ...(isSameTrigger ? {} : { ...trigger, pipelineId: trigger.pipelineId ?? null, stageId: trigger.stageId ?? null }),
          ...(saved.enabled === newRule.enabled ? {} : { enabled: newRule.enabled }),
          ...(JSON.stringify(saved.actions.map(serializeAction)) === JSON.stringify(actionsPayload) ? {} : { actions: actionsPayload }),
        }
      }

      const res = await fetchWithCsrf(editingRule ? `/api/automations/rules/${editingRule.id}` : '/api/automations/rules', {
        method: editingRule ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const body: RuleResponse = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(describeRuleError(body, "Qoidani saqlab bo'lmadi"))

      toast.success(editingRule ? "Qoida o'zgartirildi" : 'Qoida saqlandi')
      resetForm()
      await loadInitial()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Qoidani saqlab bo'lmadi")
    } finally {
      setCreating(false)
    }
  }

  const toggleRule = async (rule: AutomationRule) => {
    setTogglingId(rule.id)
    setError(null)
    try {
      const res = await fetchWithCsrf(`/api/automations/rules/${rule.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !rule.enabled }),
      })
      const body: RuleResponse = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(describeRuleError(body, "Qoidani o'zgartirib bo'lmadi"))
      toast.success(rule.enabled ? "Qoida to'xtatildi" : 'Qoida yoqildi')
      await loadInitial()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Qoidani o'zgartirib bo'lmadi")
    } finally {
      setTogglingId(null)
    }
  }

  const handleDelete = async (id: string) => {
    const confirmed = await confirmAsync({
      title: "Qoidani o'chirish",
      message: "Ushbu avtomatizatsiya qoidasini o'chirishni xohlaysizmi?",
      confirmLabel: "O'chirish",
      cancelLabel: "Bekor qilish",
      variant: "destructive",
    })
    if (!confirmed) return

    setDeletingId(id)
    setError(null)
    try {
      const res = await fetchWithCsrf(`/api/automations/rules/${id}`, { method: 'DELETE' })
      const body: RuleResponse = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(describeRuleError(body, "Qoidani o'chirib bo'lmadi"))
      toast.success("Qoida o'chirildi")
      if (editingRule?.id === id) resetForm()
      await loadInitial()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Qoidani o'chirib bo'lmadi")
    } finally {
      setDeletingId(null)
    }
  }

  const toStageOptions = (stages: typeof allStages) =>
    stages.map((s) => ({ value: s.id, label: `${s.pipelineName || ''} – ${s.name}` }))
  const dealStageOptions = toStageOptions(allStages.filter((s) => s.entityType === 'deals'))
  // Muddatli qoida faqat bitimlarda ishlaydi, bosqichga kirish - bitim va lidlarda; arizalar bosqichida hech biri ishlamaydi.
  const dealAndLeadStages = allStages.filter((s) => s.entityType === 'deals' || s.entityType === 'leads')
  const triggerStageOptions = newRule.triggerType === 'time_based' ? dealStageOptions : toStageOptions(dealAndLeadStages)
  const leadCreatedPipelineId = normalizeOptionalSelectValue(newRule.triggerValues.leadCreatedPipelineId)
  const leadCreatedStageOptions = toStageOptions(
    dealAndLeadStages.filter((s) => !leadCreatedPipelineId || s.pipelineId === leadCreatedPipelineId)
  )
  const orgUnitOptions = orgUnits.map((unit) => ({ value: unit.id, label: unit.name }))
  const toMember = (id: ActionDraft['config'][string]) => (id ? { id: String(id), name: memberNames.get(String(id)) ?? null } : null)

  const renderActionFields = (action: ActionDraft, index: number) => {
    const fieldId = (name: string) => `action-${index}-${name}`
    switch (action.type) {
        case 'create_task':
          return (
            <div className="grid gap-3 md:grid-cols-3">
              <div className="space-y-1 md:col-span-3">
                <Label htmlFor={fieldId('title')}>Vazifa nomi (ixtiyoriy)</Label>
                <Input
                  id={fieldId('title')}
                  value={String(action.config.title || '')}
                  onChange={(e) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, title: e.target.value } }))}
                  placeholder="Mijozga qo'ng'iroq qilish"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor={fieldId('taskType')}>Vazifa turi</Label>
                <Select
                  value={String(action.config.taskType || 'call')}
                  onValueChange={(v) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, taskType: v } }))}
                >
                  <SelectTrigger id={fieldId('taskType')} className="bg-neutral-50 dark:bg-neutral-950 border-border">
                    <SelectValue placeholder="Tanlang" />
                  </SelectTrigger>
                  <SelectContent>
                    {TASK_TYPES.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor={fieldId('ownerId')}>Mas'ul</Label>
                <MemberPicker
                  id={fieldId('ownerId')}
                  value={toMember(action.config.ownerId)}
                  onChange={(v) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, ownerId: v?.id || '' } }))}
                  placeholder="Mas'ulni tanlang"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor={fieldId('dueInMinutes')}>Muddati (daqiqa)</Label>
                <Input
                  id={fieldId('dueInMinutes')}
                  type="number"
                  value={
                    typeof action.config.dueInMinutes === 'number' || typeof action.config.dueInMinutes === 'string'
                      ? action.config.dueInMinutes
                      : ''
                  }
                  onChange={(e) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, dueInMinutes: Number(e.target.value) } }))}
                  placeholder="60"
                />
              </div>
            </div>
          )
        case 'add_tag':
        case 'remove_tag':
          return (
            <div className="space-y-1">
              <Label htmlFor={fieldId('tag')}>Teg</Label>
              <Input
                id={fieldId('tag')}
                value={String(action.config.tag || '')}
                onChange={(e) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, tag: e.target.value } }))}
                placeholder="vip"
              />
            </div>
          )
        case 'assign_user':
          return (
            <div className="space-y-1">
              <Label htmlFor={fieldId('userId')}>Xodim</Label>
              <MemberPicker
                id={fieldId('userId')}
                value={toMember(action.config.userId)}
                onChange={(v) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, userId: v?.id || '' } }))}
                placeholder="Xodimni tanlang"
              />
            </div>
          )
        case 'assign_round_robin_online':
          return (
            <div className="space-y-4">
              <div className="grid gap-3 md:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor={fieldId('roleName')}>Rol nomi</Label>
                  <Input
                    id={fieldId('roleName')}
                    value={String(action.config.roleName ?? 'Operator')}
                    onChange={(e) =>
                      updateAction(index, (draft) => ({
                        ...draft,
                        config: {
                          ...draft.config,
                          roleName: e.target.value,
                        },
                      }))
                    }
                    placeholder="Operator"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={fieldId('orgUnitId')}>Bo'lim</Label>
                  <Select
                    value={String(action.config.orgUnitId || 'pipeline')}
                    onValueChange={(value) =>
                      updateAction(index, (draft) => ({
                        ...draft,
                        config: {
                          ...draft.config,
                          orgUnitId: value === 'pipeline' ? '' : value,
                        },
                      }))
                    }
                  >
                    <SelectTrigger id={fieldId('orgUnitId')} className="bg-neutral-50 dark:bg-neutral-950 border-border">
                      <SelectValue placeholder="Voronka bo'limi" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="pipeline">Voronka bo'limi</SelectItem>
                      {orgUnitOptions.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox
                  id={`round-robin-online-${index}`}
                  checked={action.config.requireOnline !== false}
                  onCheckedChange={(checked) =>
                    updateAction(index, (draft) => ({
                      ...draft,
                      config: {
                        ...draft.config,
                        requireOnline: Boolean(checked),
                      },
                    }))
                  }
                />
                <Label htmlFor={`round-robin-online-${index}`} className="cursor-pointer text-sm font-normal">
                  Faqat liniyadagi xodimlarni hisobga olsin
                </Label>
              </div>
            </div>
          )
        case 'change_field':
          return (
            <div className="grid gap-3 md:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor={fieldId('field')}>Maydon</Label>
                <Select
                  value={String(action.config.field || 'ownerId')}
                  onValueChange={(v) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, field: v, value: '' } }))}
                >
                  <SelectTrigger id={fieldId('field')} className="bg-neutral-50 dark:bg-neutral-950 border-border">
                    <SelectValue placeholder="Tanlang" />
                  </SelectTrigger>
                  <SelectContent>
                    {CHANGE_FIELDS.map(([value, label]) => (
                      <SelectItem key={value} value={value}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor={fieldId('value')}>Qiymat</Label>
                {action.config.field === 'stageId' ? (
                  <Select
                    value={String(action.config.value || '')}
                    onValueChange={(v) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, value: v } }))}
                  >
                    <SelectTrigger id={fieldId('value')} className="bg-neutral-50 dark:bg-neutral-950 border-border">
                      <SelectValue placeholder="Bosqichni tanlang" />
                    </SelectTrigger>
                    <SelectContent>
                      {dealStageOptions.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : action.config.field === 'ownerId' ? (
                  <MemberPicker
                    id={fieldId('value')}
                    value={toMember(action.config.value)}
                    onChange={(v) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, value: v?.id || '' } }))}
                    placeholder="Mas'ulni tanlang"
                  />
                ) : action.config.field === 'status' ? (
                  <Select
                    value={String(action.config.value || '')}
                    onValueChange={(v) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, value: v } }))}
                  >
                    <SelectTrigger id={fieldId('value')} className="bg-neutral-50 dark:bg-neutral-950 border-border">
                      <SelectValue placeholder="Holatni tanlang" />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.entries(DEAL_STATUS_LABELS).map(([value, label]) => (
                        <SelectItem key={value} value={value}>
                          {label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    id={fieldId('value')}
                    value={String(action.config.value ?? '')}
                    onChange={(e) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, value: e.target.value } }))}
                    placeholder="Qiymat"
                  />
                )}
              </div>
            </div>
          )
      case 'complete_deal_tasks':
        return (
          <div className="flex items-center gap-2">
            <Checkbox
              id={fieldId('onlyAutomationTasks')}
              checked={action.config.onlyAutomationTasks !== false}
              onCheckedChange={(checked) =>
                updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, onlyAutomationTasks: Boolean(checked) } }))
              }
            />
            <Label htmlFor={fieldId('onlyAutomationTasks')} className="cursor-pointer text-sm font-normal">
              Faqat robot yaratgan vazifalar
            </Label>
          </div>
        )
      case 'complete_task':
        return (
          <div className="space-y-1">
            <Label htmlFor={fieldId('taskId')}>Vazifa ID</Label>
            <Input
              id={fieldId('taskId')}
              value={String(action.config.taskId || '')}
              onChange={(e) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, taskId: e.target.value } }))}
              placeholder="ID kiriting"
            />
          </div>
        )
      case 'send_email':
        return (
          <div className="space-y-3">
            <div className="grid gap-3 md:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor={fieldId('to')}>Kimga (ixtiyoriy)</Label>
                  <Input
                    id={fieldId('to')}
                    value={String(action.config.to || '')}
                    onChange={(e) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, to: e.target.value } }))}
                    placeholder="mijoz@misol.uz"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={fieldId('subject')}>Mavzu</Label>
                  <Input
                    id={fieldId('subject')}
                    value={String(action.config.subject || '')}
                    onChange={(e) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, subject: e.target.value } }))}
                    placeholder="Eslatma"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor={fieldId('body')}>Matn</Label>
                <Textarea
                  id={fieldId('body')}
                  className="min-h-25"
                  value={String(action.config.body || '')}
                  onChange={(e) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, body: e.target.value } }))}
                  placeholder="Email matni"
                />
            </div>
          </div>
        )
      case 'send_webhook':
        return (
          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor={fieldId('url')}>URL</Label>
              <Input
                id={fieldId('url')}
                value={String(action.config.url || '')}
                onChange={(e) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, url: e.target.value } }))}
                placeholder="https://example.com/webhook"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor={fieldId('secret')}>Maxfiy kalit (ixtiyoriy)</Label>
              <Input
                id={fieldId('secret')}
                value={String(action.config.secret || '')}
                onChange={(e) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, secret: e.target.value } }))}
                placeholder="secret"
              />
            </div>
          </div>
        )
      case 'send_sms':
        return (
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor={fieldId('phone')}>Telefon raqami (ixtiyoriy)</Label>
              <Input
                id={fieldId('phone')}
                value={String(action.config.phone || '')}
                onChange={(e) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, phone: e.target.value } }))}
                placeholder="+998901234567"
              />
              <p className="text-xs text-neutral-500 dark:text-neutral-400">Bo'sh qoldirilsa, SMS mijoz telefoniga yuboriladi.</p>
            </div>
            <div className="space-y-1">
              <Label htmlFor={fieldId('body')}>SMS matni</Label>
              <Textarea
                id={fieldId('body')}
                className="min-h-25"
                value={String(action.config.body || '')}
                onChange={(e) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, body: e.target.value } }))}
                placeholder="Xabar matni"
              />
            </div>
          </div>
        )
      case 'send_notification':
        return (
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor={fieldId('recipientId')}>Qabul qiluvchi (ixtiyoriy)</Label>
              <MemberPicker
                id={fieldId('recipientId')}
                value={toMember(action.config.recipientId)}
                onChange={(v) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, recipientId: v?.id || '' } }))}
                placeholder="Bo'sh qolsa — bitim mas'uli"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor={fieldId('subject')}>Sarlavha</Label>
              <Input
                id={fieldId('subject')}
                value={String(action.config.subject || '')}
                onChange={(e) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, subject: e.target.value } }))}
                placeholder="Bildirishnoma sarlavhasi"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor={fieldId('message')}>Matn</Label>
              <Textarea
                id={fieldId('message')}
                className="min-h-25"
                value={String(action.config.message || '')}
                onChange={(e) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, message: e.target.value } }))}
                placeholder="Bildirishnoma matni"
              />
            </div>
          </div>
        )
      case 'wait_delay':
        return (
          <div className="space-y-1">
            <Label htmlFor={fieldId('delayMinutes')}>Kutish vaqti (daqiqa)</Label>
            <Input
              id={fieldId('delayMinutes')}
              type="number"
              min={1}
              value={
                typeof action.config.delayMinutes === 'number' || typeof action.config.delayMinutes === 'string'
                  ? action.config.delayMinutes
                  : ''
              }
              onChange={(e) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, delayMinutes: Number(e.target.value) } }))}
              placeholder="15"
            />
          </div>
        )
      default:
        return null
    }
  }

  const withDetails = (text: string, details: Array<[label: string, value: string | undefined]>) => {
    const known = details.filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`)
    return known.length > 0 ? `${text} (${known.join(', ')})` : text
  }

  const describeTrigger = (rule: AutomationRule) => {
    const config = rule.triggerConfigJson ?? {}
    const pipeline = rule.pipeline?.name
    const stage = rule.stage?.name ?? allStages.find((item) => item.id === config.stageId)?.name
    switch (rule.triggerType) {
      case 'stage_entry':
        return withDetails(`${stage ? `"${stage}" bosqichiga` : 'Bosqichga'} kirganda`, [['voronka', pipeline]])
      case 'lead_created':
        return withDetails('Lid yaratilganda', [['voronka', pipeline], ['bosqich', stage]])
      case 'message_received':
        return withDetails('Xabar qabul qilinganda', [
          ['kanal', config.channel && (AUTOMATION_CHANNEL_LABELS[config.channel.trim().toLowerCase()] ?? config.channel)],
          ['suhbat', config.conversationId],
        ])
      case 'time_based':
        return withDetails(`${stage ? `"${stage}" bosqichida` : 'Bosqichda'} ${config.afterMinutes ?? '?'} daqiqa turgandan so'ng`, [['voronka', pipeline]])
      default:
        return withDetails('Voronka triggeri', [['voronka', pipeline]])
    }
  }

  const describeFieldValue = ({ field, value }: ActionConfig) => {
    switch (field) {
      case 'ownerId':
        return memberNames.get(String(value))
      case 'stageId':
        return allStages.find((item) => item.id === value)?.name
      case 'status':
        return Object.entries(DEAL_STATUS_LABELS).find(([status]) => status === value)?.[1]
      case 'valueCents':
        return new Intl.NumberFormat(UZ_NUMBER_LOCALE).format(Number(value) / 100)
      default:
        return value
    }
  }

  const describeAction = (action: AutomationAction) => {
    switch (action.type) {
      case 'create_task':
        return withDetails(`Vazifa yaratish: ${TASK_TYPES.find((item) => item.value === action.configJson?.type)?.label ?? 'Vazifa'}`, [
          ['nomi', action.configJson?.title],
          ["mas'ul", memberNames.get(action.configJson?.ownerId ?? '')],
        ])
      case 'add_tag':
        return `"${action.configJson?.tag || ''}" tegini qo'shish`
      case 'remove_tag':
        return `"${action.configJson?.tag || ''}" tegini olib tashlash`
      case 'assign_user':
        return withDetails('Xodimga biriktirish', [['xodim', memberNames.get(action.configJson?.userId ?? '')]])
      case 'assign_round_robin_online':
        return `Online xodimlarga navbat bilan biriktirish`
      case 'change_field':
        return withDetails(
          `Maydonni o'zgartirish: ${CHANGE_FIELDS.find(([value]) => value === action.configJson?.field)?.[1] ?? 'maydon'}`,
          [['yangi qiymat', describeFieldValue(action.configJson ?? {})]]
        )
      case 'complete_deal_tasks':
        return `Bitimning ochiq vazifalarini yakunlash`
      case 'complete_task':
        return `Vazifani yakunlash`
      case 'send_email':
        return `Email yuborish${action.configJson?.to ? ` (${action.configJson.to}ga)` : ''}`
      case 'send_webhook':
        return `Webhook yuborish: ${action.configJson?.url || ''}`
      case 'send_sms':
        return `SMS yuborish${action.configJson?.phone ? ` (${action.configJson.phone}ga)` : ''}`
      case 'send_notification':
        return `Bildirishnoma yuborish: ${action.configJson?.title || ''}`
      case 'wait_delay':
        return `${action.configJson?.delayMinutes || 0} daqiqa kutish`
      default:
        // Boshqa robotlar voronkadagi robotlar oynasida sozlanadi va u yerda to'liq ko'rinadi
        return 'Voronka roboti'
    }
  }

    const tv = newRule.triggerValues

    return (
      <Card>
      <CardHeader className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div>
          <CardTitle>Avtomatizatsiyalar</CardTitle>
          <CardDescription>Voronkada voqealar sodir bo'lganda amallarni ishga tushirish.</CardDescription>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={loadInitial} disabled={refreshing}>
            {refreshing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            <span className="ml-2">Yangilash</span>
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        {error && <div className="rounded-md border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</div>}

        {(canCreate || editingRule) && <div className="rounded-md border border-border">
          <div className="flex items-center justify-between px-4 py-3">
            <div className="space-y-1">
              <h3 ref={formTitleRef} tabIndex={-1} className="scroll-mt-24 text-sm font-medium text-neutral-950 outline-none dark:text-neutral-50">
                {editingRule ? 'Qoidani tahrirlash' : 'Qoida yaratish'}
              </h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">Triggerni tanlang va bir yoki bir nechta amallarni biriktiring.</p>
            </div>
            <div className="flex items-center gap-2">
              {editingRule && (
                <Button variant="outline" size="sm" onClick={() => void cancelEditing()} disabled={creating}>
                  Bekor qilish
                </Button>
              )}
              <Button size="sm" onClick={handleSaveRule} disabled={creating}>
                {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                <span className="ml-2">Qoidani saqlash</span>
              </Button>
            </div>
          </div>
          {formError && (
            <div role="alert" className="mx-4 mb-3 rounded-md border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive">{formError}</div>
          )}
          <Separator />
            <div className="space-y-4 px-4 py-4">
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="rule-trigger-type">Trigger turi</Label>
                  <Select
                    value={newRule.triggerType}
                    onValueChange={(v) => changeRule((prev) => ({ ...prev, triggerType: v as (typeof TRIGGER_TYPES)[number]['value'] }))}
                  >
                    <SelectTrigger id="rule-trigger-type" className="bg-neutral-50 dark:bg-neutral-950 border-border">
                      <SelectValue placeholder="Tanlang" />
                    </SelectTrigger>
                    <SelectContent>
                      {TRIGGER_TYPES.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {(newRule.triggerType === 'stage_entry' || newRule.triggerType === 'time_based') && (
                  <div className="space-y-1">
                    <Label htmlFor="rule-stage">Bosqich</Label>
                    <Select 
                      value={newRule.triggerType === 'stage_entry' ? tv.stageEntryStageId : tv.timeStageId} 
                      onValueChange={(v) => changeRule((prev) => ({
                        ...prev, 
                        triggerValues: { 
                          ...prev.triggerValues, 
                          [newRule.triggerType === 'stage_entry' ? 'stageEntryStageId' : 'timeStageId']: v 
                        } 
                      }))}
                    >
                      <SelectTrigger id="rule-stage" className="bg-neutral-50 dark:bg-neutral-950 border-border">
                        <SelectValue placeholder="Bosqichni tanlang" />
                      </SelectTrigger>
                      <SelectContent>
                        {triggerStageOptions.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}

                {newRule.triggerType === 'lead_created' && (
                  <>
                    <div className="space-y-1">
                      <Label htmlFor="rule-lead-pipeline">Voronka (ixtiyoriy)</Label>
                      <Select 
                        value={tv.leadCreatedPipelineId} 
                        onValueChange={(v) => changeRule((prev) => ({ ...prev, triggerValues: { ...prev.triggerValues, leadCreatedPipelineId: v, leadCreatedStageId: '' } }))}
                      >
                        <SelectTrigger id="rule-lead-pipeline" className="bg-neutral-50 dark:bg-neutral-950 border-border">
                          <SelectValue placeholder="Istalgan voronka" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="any">Istalgan voronka</SelectItem>
                          {pipelines.filter((p) => p.entityType !== 'applications').map((p) => (
                            <SelectItem key={p.id} value={p.id}>
                              {p.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="rule-lead-stage">Bosqich (ixtiyoriy)</Label>
                      <Select 
                        value={tv.leadCreatedStageId} 
                        onValueChange={(v) => changeRule((prev) => ({ ...prev, triggerValues: { ...prev.triggerValues, leadCreatedStageId: v } }))}
                      >
                        <SelectTrigger id="rule-lead-stage" className="bg-neutral-50 dark:bg-neutral-950 border-border">
                          <SelectValue placeholder="Istalgan bosqich" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="any">Istalgan bosqich</SelectItem>
                          {leadCreatedStageOptions.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </>
                )}

                {newRule.triggerType === 'message_received' && (
                  <>
                    <div className="space-y-1">
                      <Label htmlFor="rule-channel">Kanal (ixtiyoriy)</Label>
                      <Select
                        value={tv.messageChannel}
                        onValueChange={(v) => changeRule((prev) => ({ ...prev, triggerValues: { ...prev.triggerValues, messageChannel: v } }))}
                      >
                        <SelectTrigger id="rule-channel" className="bg-neutral-50 dark:bg-neutral-950 border-border">
                          <SelectValue placeholder="Istalgan kanal" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="any">Istalgan kanal</SelectItem>
                          {Object.entries(AUTOMATION_CHANNEL_LABELS).map(([value, label]) => (
                            <SelectItem key={value} value={value}>
                              {label}
                            </SelectItem>
                          ))}
                          {/* Eski qoidada xato yozilgan kanal: tanlov bo'sh ko'rinmasin */}
                          {editingRule && normalizeOptionalSelectValue(tv.messageChannel) && !AUTOMATION_CHANNEL_LABELS[tv.messageChannel] && (
                            <SelectItem value={tv.messageChannel}>{tv.messageChannel} (bunday kanal yo'q)</SelectItem>
                          )}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="rule-conversation">Suhbat ID (ixtiyoriy)</Label>
                      <Input
                        id="rule-conversation"
                        value={tv.messageConversationId}
                        onChange={(e) => changeRule((prev) => ({ ...prev, triggerValues: { ...prev.triggerValues, messageConversationId: e.target.value } }))}
                        placeholder="ID kiriting"
                      />
                    </div>
                  </>
                )}

                {newRule.triggerType === 'time_based' && (
                  <div className="space-y-1">
                    <Label htmlFor="rule-after-minutes">Kutish vaqti (daqiqa)</Label>
                    <Input
                      id="rule-after-minutes"
                      type="number"
                      min={1}
                      value={tv.timeAfterMinutes || ''}
                      onChange={(e) => changeRule((prev) => ({ ...prev, triggerValues: { ...prev.triggerValues, timeAfterMinutes: Number(e.target.value) } }))}
                      placeholder="60"
                    />
                  </div>
                )}

                <div className="flex items-center gap-2 pt-6">
                  <Checkbox
                    id="rule-enabled"
                    checked={newRule.enabled}
                    onCheckedChange={(checked) => changeRule((prev) => ({ ...prev, enabled: Boolean(checked) }))}
                  />
                  <Label htmlFor="rule-enabled" className="text-sm font-normal cursor-pointer">
                    Yoqilgan
                  </Label>
                </div>
              </div>

    
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-semibold text-neutral-950 dark:text-neutral-50">Amallar</h4>
                  <Button variant="outline" size="sm" onClick={addAction}>
                    <Plus className="h-4 w-4" />
                    <span className="ml-2">Amal qo'shish</span>
                  </Button>
                </div>
                <div className="space-y-3">
                  {newRule.actions.map((action, index) => (
                    <div key={index} className="rounded-md border border-border p-4">
                      <div className="flex items-center justify-between">
                        <div className="space-y-1">
                          <Label htmlFor={`action-${index}-type`} className="text-xs uppercase text-neutral-500 dark:text-neutral-400">{index + 1}-Amal</Label>
                          <Select
                            value={action.type}
                            onValueChange={(v) =>
                              // Select "Mas'ul"ni ko'rsatadi - qiymat maydoni ham xodim tanlagich bo'lishi uchun u configda tursin
                              updateAction(index, () => ({ type: v as ActionDraft['type'], config: v === 'change_field' ? { field: 'ownerId' } : {} }))
                            }
                          >
                            <SelectTrigger id={`action-${index}-type`} className="bg-neutral-50 dark:bg-neutral-950 border-border w-[200px]">
                              <SelectValue placeholder="Tanlang" />
                            </SelectTrigger>
                            <SelectContent>
                              {ACTION_TYPES.filter(
                                ({ value }) =>
                                  value === action.type || (value !== 'complete_task' && (!isLeadScope || LEAD_SAFE_ACTION_TYPES.has(value)))
                              ).map((opt) => (
                                <SelectItem key={opt.value} value={opt.value}>
                                  {opt.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <Button variant="ghost" size="sm" aria-label="Amalni olib tashlash" onClick={() => removeAction(index)}>
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                      <div className="mt-3 space-y-3">{renderActionFields(action, index)}</div>
                    </div>
                  ))}
                  {newRule.actions.length === 0 && (
                    <div className="rounded-md border border-dashed border-border px-4 py-6 text-center text-sm text-neutral-500 dark:text-neutral-400">
                      Hozircha amallar yo'q. Kamida bittasini qo'shing.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>}

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-neutral-950 dark:text-neutral-50">Mavjud qoidalar</h3>
              {loading && <span className="text-xs text-neutral-500 dark:text-neutral-400">Yuklanmoqda…</span>}
            </div>
            {rules.length === 0 && !loading ? (
              <div className="rounded-md border border-dashed border-border px-4 py-6 text-center text-sm text-neutral-500 dark:text-neutral-400">Hozircha avtomatizatsiya qoidalari yo'q.</div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Trigger</TableHead>
                    <TableHead>Amallar</TableHead>
                    <TableHead>Holat</TableHead>
                    <TableHead className="text-right">Boshqaruv</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                    {rules.map((rule) => (
                      <TableRow key={rule.id}>
                        <TableCell className="max-w-xs text-sm text-neutral-950 dark:text-neutral-50">
                          {rule.name && <div className="font-medium">{rule.name}</div>}
                          <div>{describeTrigger(rule)}</div>
                        </TableCell>
                        <TableCell className="space-y-1 text-sm text-neutral-500 dark:text-neutral-400">
                          {rule.actions.map((action) => (
                            <div key={action.id}>{describeAction(action)}</div>
                          ))}
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2 text-sm text-neutral-950 dark:text-neutral-50">
                            {rule.enabled ? <ToggleRight className="h-4 w-4 text-green-600" /> : <ToggleLeft className="h-4 w-4 text-neutral-500 dark:text-neutral-400" />}
                            <span>{rule.enabled ? 'Yoqilgan' : 'To\'xtatilgan'}</span>
                          </div>
                        </TableCell>
                      <TableCell className="text-right space-x-2">
                        {canEdit && isEditableHere(rule) && (
                          <Button variant="outline" size="sm" onClick={() => startEditing(rule)} disabled={creating || editingRule?.id === rule.id}>
                            <Pencil className="h-4 w-4" />
                            <span className="ml-2">Tahrirlash</span>
                          </Button>
                        )}
                        {canEdit && (
                          <Button variant="outline" size="sm" onClick={() => toggleRule(rule)} disabled={togglingId === rule.id}>
                            {togglingId === rule.id ? <Loader2 className="h-4 w-4 animate-spin" /> : rule.enabled ? <ToggleLeft className="h-4 w-4" /> : <ToggleRight className="h-4 w-4" />}
                            <span className="ml-2">{rule.enabled ? 'To\'xtatish' : 'Yoqish'}</span>
                          </Button>
                        )}
                        {canDelete && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-destructive hover:text-destructive/90"
                            onClick={() => handleDelete(rule.id)}
                            disabled={deletingId === rule.id}
                          >
                            {deletingId === rule.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash className="h-4 w-4" />}
                            <span className="ml-2">O'chirish</span>
                          </Button>
                        )}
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

export default AutomationsSettings
