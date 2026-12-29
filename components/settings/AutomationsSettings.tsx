'use client'

import { useEffect, useMemo, useState } from 'react'
import { Loader2, Plus, RefreshCw, Save, Trash, ToggleLeft, ToggleRight, X } from 'lucide-react'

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
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"

const TRIGGER_TYPES = [
  { value: 'stage_entry', label: 'Bosqichga kirish' },
  { value: 'lead_created', label: 'Lid yaratilganda' },
  { value: 'message_received', label: 'Xabar kelganda' },
  { value: 'time_based', label: 'Vaqtga asoslangan (bosqichdan keyin)' },
] as const

const ACTION_TYPES = [
  { value: 'create_task', label: 'Vazifa yaratish' },
  { value: 'add_tag', label: 'Teg qo\'shish' },
  { value: 'remove_tag', label: 'Tegni olib tashlash' },
  { value: 'assign_user', label: 'Xodimga biriktirish' },
  { value: 'assign_round_robin_online', label: 'Online operatorlarga navbat bilan biriktirish' },
  { value: 'change_field', label: 'Maydonni o\'zgartirish' },
  { value: 'complete_task', label: 'Vazifani yakunlash' },
  { value: 'send_email', label: 'Email yuborish' },
  { value: 'send_webhook', label: 'Webhook yuborish' },
  { value: 'send_sms', label: 'SMS yuborish' },
  { value: 'send_notification', label: 'Bildirishnoma yuborish' },
  { value: 'wait_delay', label: 'Kutish (delay)' },
] as const

const TASK_TYPES = [
  { value: 'call', label: 'Qo\'ng\'iroq' },
  { value: 'meet', label: 'Uchrashuv' },
  { value: 'message', label: 'Xabar' },
  { value: 'email', label: 'Email' },
] as const

const CHANGE_FIELDS = [
  { value: 'ownerId', label: 'Mas\'ul' },
  { value: 'leadSource', label: 'Lid manbasi' },
  { value: 'status', label: 'Holat' },
  { value: 'stageId', label: 'Bosqich' },
  { value: 'valueCents', label: 'Narxi ($)' },
] as const

interface Stage {
  id: string
  name: string
  pipelineId: string
}

interface Pipeline {
  id: string
  name: string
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

interface PipelinesResponse {
  pipelines?: Pipeline[]
  error?: string
}

interface RulesResponse {
  error?: string
}

interface OrgStructureResponse {
  flatUnits?: OrgUnitOption[]
  error?: string
}

interface RuleResponse {
  error?: string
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
const normalizeOptionalSelectValue = (value: string) => (value && value !== 'any' ? value : undefined)

const AutomationsSettings = () => {
  const { confirmAsync } = useConfirmDialog()
  const [pipelines, setPipelines] = useState<Pipeline[]>([])
  const [orgUnits, setOrgUnits] = useState<OrgUnitOption[]>([])
  const [rules, setRules] = useState<AutomationRule[]>([])

  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [newRule, setNewRule] = useState<{
    triggerType: (typeof TRIGGER_TYPES)[number]['value']
    enabled: boolean
    pipelineId: string
    stageId: string
    triggerValues: TriggerValues
    actions: ActionDraft[]
  }>({ triggerType: 'stage_entry', enabled: true, pipelineId: '', stageId: '', triggerValues: defaultTriggerValues, actions: [defaultAction()] })

  const [creating, setCreating] = useState(false)
  const [togglingId, setTogglingId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const allStages = useMemo(() => pipelines.flatMap((p) => p.stages.map((s) => ({ ...s, pipelineName: p.name }))), [pipelines])

  useEffect(() => {
    void loadInitial()
  }, [])

  const loadInitial = async () => {
    setRefreshing(true)
    setError(null)
    try {
      const [pipelinesRes, rulesRes, orgUnitsRes] = await Promise.all([
        fetch('/api/pipelines'),
        fetch('/api/automations/rules'),
        fetch('/api/org-structure'),
      ])
      const pipelinesBody: PipelinesResponse = await pipelinesRes.json().catch(() => ({}))
      const rulesBody = await rulesRes.json().catch(() => []) as AutomationRule[] | RulesResponse
      const orgUnitsBody: OrgStructureResponse = await orgUnitsRes.json().catch(() => ({}))
      if (!pipelinesRes.ok) throw new Error(pipelinesBody.error || 'Failed to load pipelines')
      if (!rulesRes.ok) throw new Error((rulesBody as RulesResponse).error || 'Failed to load automation rules')
      if (!orgUnitsRes.ok) throw new Error(orgUnitsBody.error || "Bo'limlarni yuklab bo'lmadi")
      setPipelines(pipelinesBody.pipelines || [])
      setRules(rulesBody as AutomationRule[])
      setOrgUnits((orgUnitsBody.flatUnits || []).filter((unit) => unit.type === 'DEPARTMENT'))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load automations')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }

  const resetForm = () => {
    setNewRule({ triggerType: 'stage_entry', enabled: true, pipelineId: '', stageId: '', triggerValues: defaultTriggerValues, actions: [defaultAction()] })
  }

  const addAction = () => {
    setNewRule((prev) => ({ ...prev, actions: [...prev.actions, defaultAction()] }))
  }

  const updateAction = (index: number, updater: (draft: ActionDraft) => ActionDraft) => {
    setNewRule((prev) => {
      const next = [...prev.actions]
      next[index] = updater(next[index])
      return { ...prev, actions: next }
    })
  }

  const removeAction = (index: number) => {
    setNewRule((prev) => ({ ...prev, actions: prev.actions.filter((_, i) => i !== index) }))
  }

  const buildTriggerConfig = () => {
    const tv = newRule.triggerValues
    switch (newRule.triggerType) {
      case 'stage_entry':
        return { stageId: tv.stageEntryStageId }
      case 'lead_created':
        return {
          pipelineId: normalizeOptionalSelectValue(tv.leadCreatedPipelineId),
          stageId: normalizeOptionalSelectValue(tv.leadCreatedStageId),
        }
      case 'message_received':
        return {
          channel: tv.messageChannel || undefined,
          conversationId: tv.messageConversationId || undefined,
        }
      case 'time_based':
        return { stageId: tv.timeStageId, afterMinutes: tv.timeAfterMinutes || 0 }
      default:
        return {}
    }
  }

  const serializeAction = (action: ActionDraft, index: number) => {
    switch (action.type) {
      case 'create_task':
        return {
          type: action.type,
          configJson: {
            type: action.config.taskType || 'call',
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
                ? Number(action.config.value ?? 0)
                : action.config.value || action.config.stageId || '',
          },
          order: index,
        }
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
            phone: action.config.phone || '',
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

  const handleCreateRule = async () => {
    setCreating(true)
    setError(null)
    try {
      const triggerConfig = buildTriggerConfig()
      if (newRule.triggerType === 'stage_entry' && !triggerConfig.stageId) throw new Error('Stage is required for stage entry trigger')
      if (newRule.triggerType === 'time_based' && (!triggerConfig.stageId || !triggerConfig.afterMinutes)) throw new Error('Stage and delay are required for time-based trigger')

      if (newRule.actions.length === 0) throw new Error('Add at least one action')
      for (const action of newRule.actions) {
        if ((action.type === 'add_tag' || action.type === 'remove_tag') && !String(action.config.tag || '').trim()) {
          throw new Error('Tag is required for tag actions')
        }
        if (action.type === 'assign_user' && !String(action.config.userId || '').trim()) {
          throw new Error('User ID is required for assign user action')
        }
        if (action.type === 'assign_round_robin_online' && !String(action.config.roleName || 'Operator').trim()) {
          throw new Error('Round-robin uchun rol nomi majburiy')
        }
        if (action.type === 'change_field' && (action.config.value === undefined || String(action.config.value).trim() === '')) {
          throw new Error('Value is required for change field action')
        }
        if (action.type === 'complete_task' && !String(action.config.taskId || '').trim()) {
          throw new Error('Task ID is required for complete task action')
        }
        if (action.type === 'send_email' && !String(action.config.body || '').trim()) {
          throw new Error('Email body is required')
        }
        if (action.type === 'send_webhook' && !String(action.config.url || '').trim()) {
          throw new Error('Webhook URL is required')
        }
        if (action.type === 'send_sms') {
          if (!String(action.config.phone || '').trim()) {
            throw new Error('SMS uchun telefon raqami majburiy')
          }
          if (!String(action.config.body || '').trim()) {
            throw new Error('SMS matni majburiy')
          }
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
          throw new Error('Delay daqiqasi 0 dan katta bo\'lishi kerak')
        }
      }

      const actionsPayload = newRule.actions.map(serializeAction).filter((a) => a)

      const payload: {
        triggerType: string
        triggerConfigJson: TriggerConfig
        enabled: boolean
        actions: typeof actionsPayload
        stageId?: string
        pipelineId?: string
      } = {
        triggerType: newRule.triggerType,
        triggerConfigJson: triggerConfig,
        enabled: newRule.enabled,
        actions: actionsPayload,
      }

      if (newRule.triggerType === 'stage_entry') payload.stageId = triggerConfig.stageId
      if (newRule.triggerType === 'time_based') payload.stageId = triggerConfig.stageId
      if (newRule.triggerType === 'lead_created') {
        payload.pipelineId = triggerConfig.pipelineId ?? undefined
        payload.stageId = triggerConfig.stageId ?? undefined
      }

      const res = await fetchWithCsrf('/api/automations/rules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const body: RuleResponse = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || 'Failed to create rule')

      resetForm()
      await loadInitial()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create rule')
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
      if (!res.ok) throw new Error(body.error || 'Failed to update rule')
      await loadInitial()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update rule')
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
      if (!res.ok) throw new Error(body.error || 'Failed to delete rule')
      await loadInitial()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete rule')
    } finally {
      setDeletingId(null)
    }
  }

  const stageOptions = allStages.map((s) => ({ value: s.id, label: `${s.pipelineName || ''} – ${s.name}` }))
  const orgUnitOptions = orgUnits.map((unit) => ({ value: unit.id, label: unit.name }))

  const renderActionFields = (action: ActionDraft, index: number) => {
    switch (action.type) {
        case 'create_task':
          return (
            <div className="grid gap-3 md:grid-cols-3">
              <div className="space-y-1">
                <Label>Vazifa turi</Label>
                <Select
                  value={String(action.config.taskType || 'call')}
                  onValueChange={(v) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, taskType: v } }))}
                >
                  <SelectTrigger className="bg-neutral-50 dark:bg-neutral-950 border-border">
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
                <Label>Mas'ul</Label>
                <MemberPicker
                  value={action.config.ownerId ? { id: String(action.config.ownerId), name: null } : null}
                  onChange={(v) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, ownerId: v?.id || '' } }))}
                  placeholder="Mas'ulni tanlang"
                />
              </div>
              <div className="space-y-1">
                <Label>Muddati (daqiqa)</Label>
                <Input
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
              <Label>Teg</Label>
              <Input
                value={String(action.config.tag || '')}
                onChange={(e) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, tag: e.target.value } }))}
                placeholder="vip"
              />
            </div>
          )
        case 'assign_user':
          return (
            <div className="space-y-1">
              <Label>Xodim</Label>
              <MemberPicker
                value={action.config.userId ? { id: String(action.config.userId), name: null } : null}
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
                  <Label>Rol nomi</Label>
                  <Input
                    value={String(action.config.roleName || 'Operator')}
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
                  <Label>Bo'lim</Label>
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
                    <SelectTrigger className="bg-neutral-50 dark:bg-neutral-950 border-border">
                      <SelectValue placeholder="Pipeline bo'limi" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="pipeline">Pipeline bo'limi</SelectItem>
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
                <Label>Maydon</Label>
                <Select
                  value={String(action.config.field || 'ownerId')}
                  onValueChange={(v) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, field: v, value: '' } }))}
                >
                  <SelectTrigger className="bg-neutral-50 dark:bg-neutral-950 border-border">
                    <SelectValue placeholder="Tanlang" />
                  </SelectTrigger>
                  <SelectContent>
                    {CHANGE_FIELDS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Qiymat</Label>
                {action.config.field === 'stageId' ? (
                  <Select
                    value={String(action.config.value || '')}
                    onValueChange={(v) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, value: v } }))}
                  >
                    <SelectTrigger className="bg-neutral-50 dark:bg-neutral-950 border-border">
                      <SelectValue placeholder="Bosqichni tanlang" />
                    </SelectTrigger>
                    <SelectContent>
                      {stageOptions.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : action.config.field === 'ownerId' ? (
                  <MemberPicker
                    value={action.config.value ? { id: String(action.config.value), name: null } : null}
                    onChange={(v) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, value: v?.id || '' } }))}
                    placeholder="Mas'ulni tanlang"
                  />
                ) : (
                  <Input
                    value={String(action.config.value ?? '')}
                    onChange={(e) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, value: e.target.value } }))}
                    placeholder="Qiymat"
                  />
                )}
              </div>
            </div>
          )
      case 'complete_task':
        return (
          <div className="space-y-1">
            <Label>Task ID</Label>
            <Input
              value={String(action.config.taskId || '')}
              onChange={(e) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, taskId: e.target.value } }))}
              placeholder="task id"
            />
          </div>
        )
      case 'send_email':
        return (
          <div className="space-y-3">
            <div className="grid gap-3 md:grid-cols-2">
                <div className="space-y-1">
                  <Label>Kimga (ixtiyoriy)</Label>
                  <Input
                    value={String(action.config.to || '')}
                    onChange={(e) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, to: e.target.value } }))}
                    placeholder="mijoz@misol.uz"
                  />
                </div>
                <div className="space-y-1">
                  <Label>Mavzu</Label>
                  <Input
                    value={String(action.config.subject || '')}
                    onChange={(e) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, subject: e.target.value } }))}
                    placeholder="Eslatma"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <Label>Matn</Label>
                <Textarea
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
              <Label>URL</Label>
              <Input
                value={String(action.config.url || '')}
                onChange={(e) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, url: e.target.value } }))}
                placeholder="https://example.com/webhook"
              />
            </div>
            <div className="space-y-1">
              <Label>Maxfiy kalit (ixtiyoriy)</Label>
              <Input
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
              <Label>Telefon raqami</Label>
              <Input
                value={String(action.config.phone || '')}
                onChange={(e) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, phone: e.target.value } }))}
                placeholder="+998901234567"
              />
            </div>
            <div className="space-y-1">
              <Label>SMS matni</Label>
              <Textarea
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
              <Label>Qabul qiluvchi (ixtiyoriy)</Label>
              <MemberPicker
                value={action.config.recipientId ? { id: String(action.config.recipientId), name: null } : null}
                onChange={(v) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, recipientId: v?.id || '' } }))}
                placeholder="Bitim egasi bo\'sh qolsa ishlatiladi"
              />
            </div>
            <div className="space-y-1">
              <Label>Sarlavha</Label>
              <Input
                value={String(action.config.subject || '')}
                onChange={(e) => updateAction(index, (draft) => ({ ...draft, config: { ...draft.config, subject: e.target.value } }))}
                placeholder="Bildirishnoma sarlavhasi"
              />
            </div>
            <div className="space-y-1">
              <Label>Matn</Label>
              <Textarea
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
            <Label>Kutish vaqti (daqiqa)</Label>
            <Input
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

  const describeTrigger = (rule: AutomationRule) => {
    switch (rule.triggerType) {
      case 'stage_entry':
        return `Bitim ${rule.stage?.name || rule.triggerConfigJson?.stageId || 'bosqich'}ga kirganda`
      case 'lead_created':
        return `Lid yaratilganda${rule.pipeline ? ` (${rule.pipeline.name} voronkasida)` : ''}`
      case 'message_received':
        return 'Xabar qabul qilinganda'
      case 'time_based':
        return `${rule.stage?.name || 'bosqich'}da ${rule.triggerConfigJson?.afterMinutes ?? '?'} daqiqa turgandan so'ng`
      default:
        return rule.triggerType
    }
  }

  const describeAction = (action: AutomationAction) => {
    switch (action.type) {
      case 'create_task':
        return `${action.configJson?.type || 'vazifa'} yaratish`
      case 'add_tag':
        return `"${action.configJson?.tag || ''}" tegini qo'shish`
      case 'remove_tag':
        return `"${action.configJson?.tag || ''}" tegini olib tashlash`
      case 'assign_user':
        return `Xodimga biriktirish`
      case 'assign_round_robin_online':
        return `Online xodimlarga navbat bilan biriktirish`
      case 'change_field':
        return `Maydonni o'zgartirish: ${action.configJson?.field || 'maydon'}`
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
        return action.type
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

        <div className="rounded-md border border-border">
          <div className="flex items-center justify-between px-4 py-3">
            <div className="space-y-1">
              <h3 className="text-sm font-medium text-neutral-950 dark:text-neutral-50">Qoida yaratish</h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">Triggerni tanlang va bir yoki bir nechta amallarni biriktiring.</p>
            </div>
            <Button size="sm" onClick={handleCreateRule} disabled={creating}>
              {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              <span className="ml-2">Qoidani saqlash</span>
            </Button>
          </div>
          <Separator />
            <div className="space-y-4 px-4 py-4">
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-1">
                  <Label>Trigger turi</Label>
                  <Select 
                    value={newRule.triggerType} 
                    onValueChange={(v) => setNewRule((prev) => ({ ...prev, triggerType: v as (typeof TRIGGER_TYPES)[number]['value'] }))}
                  >
                    <SelectTrigger className="bg-neutral-50 dark:bg-neutral-950 border-border">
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
                    <Label>Bosqich (Stage)</Label>
                    <Select 
                      value={newRule.triggerType === 'stage_entry' ? tv.stageEntryStageId : tv.timeStageId} 
                      onValueChange={(v) => setNewRule((prev) => ({ 
                        ...prev, 
                        triggerValues: { 
                          ...prev.triggerValues, 
                          [newRule.triggerType === 'stage_entry' ? 'stageEntryStageId' : 'timeStageId']: v 
                        } 
                      }))}
                    >
                      <SelectTrigger className="bg-neutral-50 dark:bg-neutral-950 border-border">
                        <SelectValue placeholder="Bosqichni tanlang" />
                      </SelectTrigger>
                      <SelectContent>
                        {stageOptions.map((opt) => (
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
                    {/*
                      TODO(pipeline-entity-type): bu picker hozircha barcha voronkalarni ko'rsatadi, lid
                      voronkalari esa boshqa joylarda (`/api/pipelines?purpose=leads` — WebformsSettings,
                      LeadsBoard) server tomonidagi nom bo'yicha kalit so'z filtri ("lid", "lead", "call center")
                      bilan ajratiladi (app/api/pipelines/route.ts → pipelineMatchesPurpose). Pipeline.entityType
                      paydo bo'lgach, bu yerda ham, o'sha endpointda ham nom o'rniga entityType === 'lead' bo'yicha
                      filtrlash kerak. Hozircha xatti-harakat ataylab o'zgartirilmagan.
                    */}
                    <div className="space-y-1">
                      <Label>Voronka (Pipeline - ixtiyoriy)</Label>
                      <Select 
                        value={tv.leadCreatedPipelineId} 
                        onValueChange={(v) => setNewRule((prev) => ({ ...prev, triggerValues: { ...prev.triggerValues, leadCreatedPipelineId: v } }))}
                      >
                        <SelectTrigger className="bg-neutral-50 dark:bg-neutral-950 border-border">
                          <SelectValue placeholder="Istalgan voronka" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="any">Istalgan voronka</SelectItem>
                          {pipelines.map((p) => (
                            <SelectItem key={p.id} value={p.id}>
                              {p.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label>Bosqich (Stage - ixtiyoriy)</Label>
                      <Select 
                        value={tv.leadCreatedStageId} 
                        onValueChange={(v) => setNewRule((prev) => ({ ...prev, triggerValues: { ...prev.triggerValues, leadCreatedStageId: v } }))}
                      >
                        <SelectTrigger className="bg-neutral-50 dark:bg-neutral-950 border-border">
                          <SelectValue placeholder="Istalgan bosqich" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="any">Istalgan bosqich</SelectItem>
                          {stageOptions.map((opt) => (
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
                      <Label>Kanal (Channel - ixtiyoriy)</Label>
                      <Input
                        value={tv.messageChannel}
                        onChange={(e) => setNewRule((prev) => ({ ...prev, triggerValues: { ...prev.triggerValues, messageChannel: e.target.value } }))}
                        placeholder="telegram"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>Suhbat ID (Conversation ID - ixtiyoriy)</Label>
                      <Input
                        value={tv.messageConversationId}
                        onChange={(e) => setNewRule((prev) => ({ ...prev, triggerValues: { ...prev.triggerValues, messageConversationId: e.target.value } }))}
                        placeholder="ID kiriting"
                      />
                    </div>
                  </>
                )}

                {newRule.triggerType === 'time_based' && (
                  <div className="space-y-1">
                    <Label>Kutish vaqti (daqiqa)</Label>
                    <Input
                      type="number"
                      value={tv.timeAfterMinutes}
                      onChange={(e) => setNewRule((prev) => ({ ...prev, triggerValues: { ...prev.triggerValues, timeAfterMinutes: Number(e.target.value) } }))}
                      placeholder="60"
                    />
                  </div>
                )}

                <div className="flex items-center gap-2 pt-6">
                  <Checkbox
                    id="rule-enabled"
                    checked={newRule.enabled}
                    onCheckedChange={(checked) => setNewRule((prev) => ({ ...prev, enabled: Boolean(checked) }))}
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
                          <Label className="text-xs uppercase text-neutral-500 dark:text-neutral-400">{index + 1}-Amal</Label>
                          <Select
                            value={action.type}
                            onValueChange={(v) =>
                              updateAction(index, () => ({ type: v as ActionDraft['type'], config: {} }))
                            }
                          >
                            <SelectTrigger className="bg-neutral-50 dark:bg-neutral-950 border-border w-[200px]">
                              <SelectValue placeholder="Tanlang" />
                            </SelectTrigger>
                            <SelectContent>
                              {ACTION_TYPES.map((opt) => (
                                <SelectItem key={opt.value} value={opt.value}>
                                  {opt.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <Button variant="ghost" size="sm" onClick={() => removeAction(index)}>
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
          </div>
    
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
                        <TableCell className="max-w-xs text-sm text-neutral-950 dark:text-neutral-50">{describeTrigger(rule)}</TableCell>
                        <TableCell className="space-y-1 text-sm text-neutral-500 dark:text-neutral-400">
                          {rule.actions.map((action) => (
                            <div key={action.id} className="flex items-center gap-2">
                              <span className="rounded bg-neutral-200 dark:bg-neutral-800 px-2 py-0.5 text-xs uppercase text-neutral-500 dark:text-neutral-400">{action.type}</span>
                              <span>{describeAction(action)}</span>
                            </div>
                          ))}
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2 text-sm text-neutral-950 dark:text-neutral-50">
                            {rule.enabled ? <ToggleRight className="h-4 w-4 text-green-600" /> : <ToggleLeft className="h-4 w-4 text-neutral-500 dark:text-neutral-400" />}
                            <span>{rule.enabled ? 'Yoqilgan' : 'O\'chirilgan'}</span>
                          </div>
                        </TableCell>
                      <TableCell className="text-right space-x-2">
                        <Button variant="outline" size="sm" onClick={() => toggleRule(rule)} disabled={togglingId === rule.id}>
                          {togglingId === rule.id ? <Loader2 className="h-4 w-4 animate-spin" /> : rule.enabled ? <ToggleLeft className="h-4 w-4" /> : <ToggleRight className="h-4 w-4" />}
                          <span className="ml-2">{rule.enabled ? 'O\'chirish' : 'Yoqish'}</span>
                        </Button>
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
