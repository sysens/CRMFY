'use client'

import { useState, useEffect } from 'react'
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
import { useConfirmDialog } from '@/components/ui/confirm-dialog'
import { useWorkspaceSettings } from '@/lib/client/hooks/use-workspace-settings'
import { WorkflowExecutionPanel } from './workflows/WorkflowExecutionPanel'

interface WorkflowListResponse {
  workflows: Workflow[]
}

interface ErrorPayload {
  error?: string
}

async function fetchWorkflowList(url: string): Promise<WorkflowListResponse> {
  const response = await fetch(url)
  if (!response.ok) {
    const payload = (await response.json().catch(() => ({ error: "Workflow'lar yuklanmadi" }))) as ErrorPayload
    throw new Error(payload.error || "Workflow'lar yuklanmadi")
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
  _count?: { executions: number }
}

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue }
type JsonObject = { [key: string]: JsonValue }

const TRIGGER_TYPES = [
  { value: 'deal_created', label: 'Bitim yaratilganda', icon: Zap },
  { value: 'deal_stage_changed', label: 'Bitim bosqichi o\'zgarganda', icon: GitBranch },
  { value: 'lead_created', label: 'Lid qo\'shilganda', icon: User },
  { value: 'application_status_changed', label: 'Ariza (hujjat) statusi o\'zgarganda', icon: GitBranch },
  { value: 'visa_status_changed', label: 'Viza statusi o\'zgarganda', icon: GitBranch },
  { value: 'deadline_approaching', label: 'Ariza deadline\'i yaqinlashganda', icon: Clock },
] as const

const NODE_TYPES = [
  { value: 'send_email', label: 'Email yuborish', icon: Mail, color: 'bg-orange-500/90' },
  { value: 'send_notification', label: 'Bildirishnoma', icon: Bell, color: 'bg-amber-500/90' },
  { value: 'send_telegram', label: 'Telegram xabar (eskirgan)', icon: MessageSquare, color: 'bg-orange-500/90' },
  { value: 'wait', label: 'Kutish', icon: Clock, color: 'bg-slate-500/90' },
  { value: 'condition', label: 'Shart', icon: GitBranch, color: 'bg-violet-500/90' },
  { value: 'assign_user', label: 'Xodimga biriktirish', icon: User, color: 'bg-emerald-500/90' },
  { value: 'update_status', label: 'Status o\'zgartirish', icon: Settings, color: 'bg-orange-500/90' },
  { value: 'create_task', label: 'Task yaratish', icon: ClipboardCheck, color: 'bg-rose-500/90' },
  { value: 'set_field', label: 'Field update', icon: Settings, color: 'bg-teal-500/90' },
  { value: 'webhook', label: 'Webhook', icon: Webhook, color: 'bg-indigo-500/90' },
  { value: 'approval', label: 'Approval', icon: ClipboardCheck, color: 'bg-lime-500/90' },
  { value: 'request_form', label: 'Form request', icon: FileSignature, color: 'bg-fuchsia-500/90' },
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

function synchronizeNextNodes(nodes: WorkflowNode[]): WorkflowNode[] {
  const nodeIds = new Set(nodes.map((node) => node.id))

  return nodes.map((node, index) => {
    if (node.type === 'condition') {
      const trueNodeId = typeof node.config.trueNodeId === 'string' && nodeIds.has(node.config.trueNodeId)
        ? node.config.trueNodeId
        : null
      const falseNodeId = typeof node.config.falseNodeId === 'string' && nodeIds.has(node.config.falseNodeId)
        ? node.config.falseNodeId
        : null
      const nextNodes = [trueNodeId, falseNodeId].filter((value): value is string => Boolean(value))
      return { ...node, nextNodes }
    }

    const nextNodeId = nodes[index + 1]?.id
    return {
      ...node,
      nextNodes: nextNodeId ? [nextNodeId] : [],
    }
  })
}

function normalizeWorkflowNodesForSave(nodes: WorkflowNode[]): WorkflowNode[] {
  return synchronizeNextNodes(nodes).map((node) => {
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
      return node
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

function isConfiguredNode(node: WorkflowNode): boolean {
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
        typeof node.config.operator === 'string' && node.config.operator.trim().length > 0 &&
        node.config.value !== undefined
    case 'create_task':
      return typeof node.config.title === 'string' && node.config.title.trim().length > 0
    case 'set_field':
      return typeof node.config.field === 'string' && node.config.field.trim().length > 0 &&
        node.config.value !== undefined
    case 'webhook':
      return typeof node.config.url === 'string' && node.config.url.trim().length > 0
    case 'approval':
      return typeof node.config.title === 'string' && node.config.title.trim().length > 0
    case 'request_form':
      return typeof node.config.title === 'string' && node.config.title.trim().length > 0 &&
        typeof node.config.formSchema === 'string' && node.config.formSchema.trim().length > 0
    default:
      return false
  }
}

function getNodeFlowLabel(node: WorkflowNode, nodes: WorkflowNode[]): string {
  if (node.type === 'condition') {
    const trueNodeLabel = nodes.find((item) => item.id === node.nextNodes[0])?.type
    const falseNodeLabel = nodes.find((item) => item.id === node.nextNodes[1])?.type
    const parts = [
      trueNodeLabel ? `ha → ${trueNodeLabel}` : null,
      falseNodeLabel ? `yo'q → ${falseNodeLabel}` : null,
    ].filter((value): value is string => value !== null)
    return parts.join(' | ')
  }

  const nextNode = nodes.find((item) => item.id === node.nextNodes[0])
  return nextNode ? `keyingi: ${nextNode.type}` : 'yakuniy qadam'
}

export default function WorkflowBuilder() {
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
  const [selectedNode, setSelectedNode] = useState<string | null>(null)

  useEffect(() => {
    if (editingWorkflow) {
      setForm({
        name: editingWorkflow.name,
        description: editingWorkflow.description || '',
        triggerType: editingWorkflow.trigger.type,
      })
      setNodes(synchronizeNextNodes(editingWorkflow.nodes || []))
    } else {
      setForm({ name: '', description: '', triggerType: 'deal_created' })
      setNodes([])
    }
  }, [editingWorkflow])

  const addNode = (type: WorkflowNodeType) => {
    const newNode: WorkflowNode = {
      id: `node_${Date.now()}`,
      type,
      config: {},
      position: { x: 200, y: nodes.length * 100 + 100 },
      nextNodes: [],
    }
    setNodes((prev) => synchronizeNextNodes([...prev, newNode]))
    setSelectedNode(newNode.id)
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
      toast.error('Workflow nomi kiritilishi kerak')
      return
    }
    if (nodes.length === 0) {
      toast.error('Workflow uchun kamida bitta qadam qo\'shing')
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
              trigger: { type: form.triggerType },
              nodes: normalizedNodes,
            }),
          })

          toast.success('Workflow yangilandi')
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
        toast.success('Workflow yaratildi')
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
      toast.success(workflow.isActive ? 'Workflow o\'chirildi' : 'Workflow faollashtirildi')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Xatolik yuz berdi')
    }
  }

  const handleDelete = async (id: string) => {
    const confirmed = await confirmAsync({
      title: "Workflow'ni o'chirish",
      message: "Workflow'ni o'chirishni xohlaysizmi?",
      confirmLabel: "O'chirish",
      cancelLabel: "Bekor qilish",
      variant: "destructive",
    })
    if (!confirmed) return
    try {
      await api.request(`/api/workflows?id=${id}`, { method: 'DELETE' })
      mutate('/api/workflows')
      toast.success('Workflow o\'chirildi')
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

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Zap className="w-5 h-5" />
            Workflow Builder
          </CardTitle>
          <CardDescription>
            Avtomatik jarayonlar va hodisalarni boshqarish
          </CardDescription>
        </div>
        <Button onClick={() => { setEditingWorkflow(null); setIsDialogOpen(true) }}>
          <Plus className="w-4 h-4 mr-2" />
          Yangi workflow
        </Button>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="w-6 h-6 animate-spin" />
          </div>
        ) : error ? (
          <div className="rounded-lg border border-destructive/20 bg-destructive/5 p-4">
            <p className="font-medium text-neutral-950 dark:text-neutral-50">Workflow&apos;lar yuklanmadi</p>
            <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">{error.message}</p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => void refreshWorkflows()}>
              Qayta urinish
            </Button>
          </div>
        ) : workflows.length === 0 ? (
          <div className="text-center py-8 text-neutral-500 dark:text-neutral-400">
            <Zap className="w-12 h-12 mx-auto mb-4 opacity-20" />
            <p>Workflow'lar topilmadi</p>
            <p className="text-sm">Yangi workflow yaratib, jarayonlarni avtomatlashtirishni boshlang</p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-3">
              {workflows.map((workflow) => {
                const TriggerIcon = TRIGGER_TYPES.find(t => t.value === workflow.trigger.type)?.icon || Zap

                return (
                  <div
                    key={workflow.id}
                    className="flex items-center justify-between p-4 border rounded-lg hover:bg-neutral-200/50 dark:hover:bg-neutral-800/50"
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
                            {workflow.isActive ? "Faol" : "O'chirilgan"}
                          </Badge>
                        </div>
                        {workflow.description && (
                          <p className="text-sm text-neutral-500 dark:text-neutral-400">{workflow.description}</p>
                        )}
                        <div className="flex items-center gap-3 mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                          <span>{workflow.nodes?.length || 0} ta qadam</span>
                          <span>•</span>
                          <span>{workflow._count?.executions || 0} marta ishga tushirilgan</span>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Switch
                        checked={workflow.isActive}
                        onCheckedChange={() => handleToggleActive(workflow)}
                      />
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => { setEditingWorkflow(workflow); setIsDialogOpen(true) }}
                      >
                        <Settings className="w-4 h-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleDelete(workflow.id)}
                      >
                        <Trash2 className="w-4 h-4 text-destructive" />
                      </Button>
                    </div>
                  </div>
                )
              })}
            </div>
            <WorkflowExecutionPanel />
          </div>
        )}
      </CardContent>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-hidden flex flex-col">
          <DialogHeader>
            <DialogTitle>
              {editingWorkflow ? 'Workflowni tahrirlash' : 'Yangi workflow'}
            </DialogTitle>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto">
            <div className="space-y-6">
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>Workflow nomi *</Label>
                  <Input
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="Yangi lid kelib tushganda..."
                  />
                </div>
                <div className="space-y-2">
                  <Label>Trigger (Boshlang'ich hodisa)</Label>
                  <Select value={form.triggerType} onValueChange={(value: TriggerType) => setForm({ ...form, triggerType: value })}>
                    <SelectTrigger>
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
                      Bu trigger &quot;Ta&apos;lim va xorijda o&apos;qish&quot; moduliga tegishli va modul o&apos;chiq
                      bo&apos;lgani uchun ishlamaydi. Sozlamalar → Modullar va lokalizatsiya bo&apos;limidan yoqing yoki
                      boshqa trigger tanlang.
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="space-y-2">
                <Label>Tavsif</Label>
                <Textarea
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Bu workflow nima ish bajaradi?"
                  rows={2}
                />
              </div>

              <div className="border-t pt-4">
                <div className="flex items-center justify-between mb-4">
                  <Label className="text-base">Qadamlar (Nodes)</Label>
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

                <div className="flex gap-4 min-h-[300px]">
                  <div className="flex-1 border rounded-lg p-4 bg-neutral-200/30 dark:bg-neutral-800/30">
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
                                    ? "border-orange-500 bg-orange-500/5"
                                    : "border-border hover:border-orange-500/50"
                                )}
                                onClick={() => setSelectedNode(node.id)}
                              >
                                <div className={cn("w-8 h-8 rounded flex items-center justify-center text-white", nodeType?.color || 'bg-gray-500')}>
                                  <Icon className="w-4 h-4" />
                                </div>
                                <div className="flex-1">
                                  <div className="flex items-center gap-2">
                                    <p className="font-medium text-sm">{nodeType?.label || node.type}</p>
                                    <Badge variant={isConfiguredNode(node) ? 'secondary' : 'outline'} className="h-5 px-1.5 text-[10px]">
                                      {isConfiguredNode(node) ? 'Tayyor' : 'Draft'}
                                    </Badge>
                                  </div>
                                  <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                                    {getNodeFlowLabel(node, nodes)}
                                  </p>
                                </div>
                                <div className="flex items-center gap-1">
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-6 w-6"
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
                                  onClick={(e) => { e.stopPropagation(); removeNode(node.id) }}
                                >
                                  <X className="w-3 h-3" />
                                </Button>
                              </div>
                              {index < nodes.length - 1 && (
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
                    <div className="w-64 border rounded-lg p-4">
                      <div className="flex items-center justify-between mb-4">
                        <h4 className="font-medium">{selectedNodeType?.label}</h4>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6"
                          onClick={() => setSelectedNode(null)}
                        >
                          <X className="w-3 h-3" />
                        </Button>
                      </div>

                      <div className="space-y-3">
                        {selectedNodeData.type === 'send_email' && (
                          <>
                            <div className="space-y-1">
                              <Label className="text-xs">Mavzu</Label>
                              <Input
                                value={String(selectedNodeData.config.subject || '')}
                                onChange={(e) => updateNodeConfig(selectedNode, { subject: e.target.value })}
                                placeholder="Email mavzusi"
                                className="h-8 text-sm"
                              />
                            </div>
                            <div className="space-y-1">
                              <Label className="text-xs">Matn</Label>
                              <Textarea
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
                              <Label className="text-xs">Sarlavha</Label>
                              <Input
                                value={String(selectedNodeData.config.title || '')}
                                onChange={(e) => updateNodeConfig(selectedNode, { title: e.target.value })}
                                placeholder="Bildirishnoma sarlavhasi"
                                className="h-8 text-sm"
                              />
                            </div>
                            <div className="space-y-1">
                              <Label className="text-xs">Matn</Label>
                              <Textarea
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
                            <Label className="text-xs">Xabar matni</Label>
                            <Textarea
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
                            <Label className="text-xs">Kutish vaqti (daqiqa)</Label>
                            <Input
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
                            <Label className="text-xs">Xodim ID</Label>
                            <Input
                              value={String(selectedNodeData.config.userId || '')}
                              onChange={(e) => updateNodeConfig(selectedNode, { userId: e.target.value })}
                              placeholder="user_cuid"
                              className="h-8 text-sm"
                            />
                          </div>
                        )}

                        {selectedNodeData.type === 'update_status' && (
                          <div className="space-y-1">
                            <Label className="text-xs">Yangi status</Label>
                            <Select
                              value={String(selectedNodeData.config.status || '')}
                              onValueChange={(v) => updateNodeConfig(selectedNode, { status: v })}
                            >
                              <SelectTrigger className="h-8 text-sm">
                                <SelectValue placeholder="Status tanlang" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="PREPARING">Tayyorlanmoqda</SelectItem>
                                <SelectItem value="DOCUMENTS_COLLECTING">Hujjatlar yig'ilmoqda</SelectItem>
                                <SelectItem value="SUBMITTED">Topshirildi</SelectItem>
                                <SelectItem value="UNDER_REVIEW">Ko'rib chiqilmoqda</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        )}

                        {selectedNodeData.type === 'condition' && (
                          <>
                            <div className="space-y-1">
                              <Label className="text-xs">Maydon</Label>
                              <Input
                                value={String(selectedNodeData.config.field || '')}
                                onChange={(e) => updateNodeConfig(selectedNode, { field: e.target.value })}
                                placeholder="status"
                                className="h-8 text-sm"
                              />
                            </div>
                            <div className="space-y-1">
                              <Label className="text-xs">Operator</Label>
                              <Select
                                value={String(selectedNodeData.config.operator || '')}
                                onValueChange={(value) => updateNodeConfig(selectedNode, { operator: value })}
                              >
                                <SelectTrigger className="h-8 text-sm">
                                  <SelectValue placeholder="Operator" />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="equals">Teng</SelectItem>
                                  <SelectItem value="not_equals">Teng emas</SelectItem>
                                  <SelectItem value="contains">O'z ichiga oladi</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                            <div className="space-y-1">
                              <Label className="text-xs">Qiymat</Label>
                              <Input
                                value={String(selectedNodeData.config.value || '')}
                                onChange={(e) => updateNodeConfig(selectedNode, { value: e.target.value })}
                                placeholder="won"
                                className="h-8 text-sm"
                              />
                            </div>
                            <div className="space-y-1">
                              <Label className="text-xs">Ha bo'lsa</Label>
                              <Select
                                value={String(selectedNodeData.config.trueNodeId || '')}
                                onValueChange={(value) => updateNodeConfig(selectedNode, { trueNodeId: value })}
                              >
                                <SelectTrigger className="h-8 text-sm">
                                  <SelectValue placeholder="Qadam tanlang" />
                                </SelectTrigger>
                                <SelectContent>
                                  {nodes
                                    .filter((node) => node.id !== selectedNodeData.id)
                                    .map((node) => (
                                      <SelectItem key={node.id} value={node.id}>
                                        {NODE_TYPES.find((item) => item.value === node.type)?.label || node.type}
                                      </SelectItem>
                                    ))}
                                </SelectContent>
                              </Select>
                            </div>
                            <div className="space-y-1">
                              <Label className="text-xs">Yo'q bo'lsa</Label>
                              <Select
                                value={String(selectedNodeData.config.falseNodeId || '')}
                                onValueChange={(value) => updateNodeConfig(selectedNode, { falseNodeId: value })}
                              >
                                <SelectTrigger className="h-8 text-sm">
                                  <SelectValue placeholder="Qadam tanlang" />
                                </SelectTrigger>
                                <SelectContent>
                                  {nodes
                                    .filter((node) => node.id !== selectedNodeData.id)
                                    .map((node) => (
                                      <SelectItem key={node.id} value={node.id}>
                                        {NODE_TYPES.find((item) => item.value === node.type)?.label || node.type}
                                      </SelectItem>
                                    ))}
                                </SelectContent>
                              </Select>
                            </div>
                          </>
                        )}

                        {selectedNodeData.type === 'create_task' && (
                          <>
                            <div className="space-y-1">
                              <Label className="text-xs">Task sarlavhasi</Label>
                              <Input
                                value={String(selectedNodeData.config.title || '')}
                                onChange={(e) => updateNodeConfig(selectedNode, { title: e.target.value })}
                                placeholder="Follow-up task"
                                className="h-8 text-sm"
                              />
                            </div>
                            <div className="space-y-1">
                              <Label className="text-xs">Izoh</Label>
                              <Textarea
                                value={String(selectedNodeData.config.description || '')}
                                onChange={(e) => updateNodeConfig(selectedNode, { description: e.target.value })}
                                placeholder="Task uchun izoh"
                                rows={2}
                                className="text-sm"
                              />
                            </div>
                          </>
                        )}

                        {selectedNodeData.type === 'set_field' && (
                          <>
                            <div className="space-y-1">
                              <Label className="text-xs">Field</Label>
                              <Input
                                value={String(selectedNodeData.config.field || '')}
                                onChange={(e) => updateNodeConfig(selectedNode, { field: e.target.value })}
                                placeholder="status"
                                className="h-8 text-sm"
                              />
                            </div>
                            <div className="space-y-1">
                              <Label className="text-xs">Value</Label>
                              <Input
                                value={String(selectedNodeData.config.value || '')}
                                onChange={(e) => updateNodeConfig(selectedNode, { value: e.target.value })}
                                placeholder="won"
                                className="h-8 text-sm"
                              />
                            </div>
                          </>
                        )}

                        {selectedNodeData.type === 'webhook' && (
                          <div className="space-y-1">
                            <Label className="text-xs">Webhook URL</Label>
                            <Input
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
                              <Label className="text-xs">Sarlavha</Label>
                              <Input
                                value={String(selectedNodeData.config.title || '')}
                                onChange={(e) => updateNodeConfig(selectedNode, { title: e.target.value })}
                                placeholder="Tasdiq talab qilinadi"
                                className="h-8 text-sm"
                              />
                            </div>
                            <div className="space-y-1">
                              <Label className="text-xs">Target turi</Label>
                              <Select
                                value={String(selectedNodeData.config.targetType || 'owner')}
                                onValueChange={(value) => updateNodeConfig(selectedNode, { targetType: value })}
                              >
                                <SelectTrigger className="h-8 text-sm">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="owner">Owner</SelectItem>
                                  <SelectItem value="org_manager">Org manager</SelectItem>
                                  <SelectItem value="user">Aniq user</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                          </>
                        )}

                        {selectedNodeData.type === 'request_form' && (
                          <>
                            <div className="space-y-1">
                              <Label className="text-xs">Sarlavha</Label>
                              <Input
                                value={String(selectedNodeData.config.title || '')}
                                onChange={(e) => updateNodeConfig(selectedNode, { title: e.target.value })}
                                placeholder="Forma to'ldirish"
                                className="h-8 text-sm"
                              />
                            </div>
                            <div className="space-y-1">
                              <Label className="text-xs">Form schema (JSON string)</Label>
                              <Textarea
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
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          <DialogFooter className="border-t pt-4">
            <Button variant="outline" onClick={() => setIsDialogOpen(false)}>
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
