'use client'

import { useState, useCallback, useRef, useEffect } from 'react'
import useSWR, { mutate } from 'swr'
import { 
  Play, 
  Pause, 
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
  ChevronRight,
  X,
  ArrowRight,
  GripVertical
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

const fetcher = (url: string) => fetch(url).then(res => res.json())

interface WorkflowNode {
  id: string
  type: string
  config: JsonObject
  position: { x: number; y: number }
  nextNodes: string[]
}

interface Workflow {
  id: string
  name: string
  description: string | null
  trigger: { type: string; config?: JsonObject }
  isActive: boolean
  nodes: WorkflowNode[]
  _count?: { executions: number }
}

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue }
type JsonObject = { [key: string]: JsonValue }

const TRIGGER_TYPES = [
  { value: 'deal_created', label: 'Ariza yaratilganda', icon: Zap },
  { value: 'deal_stage_changed', label: 'Ariza bosqichi o\'zgarganda', icon: GitBranch },
  { value: 'lead_created', label: 'Talaba qo\'shilganda', icon: User },
  { value: 'application_status_changed', label: 'Ariza statusi o\'zgarganda', icon: GitBranch },
  { value: 'visa_status_changed', label: 'Viza statusi o\'zgarganda', icon: GitBranch },
  { value: 'deadline_approaching', label: 'Deadline yaqinlashganda', icon: Clock },
]

const NODE_TYPES = [
  { value: 'send_email', label: 'Email yuborish', icon: Mail, color: 'bg-blue-500/90' },
  { value: 'send_notification', label: 'Bildirishnoma', icon: Bell, color: 'bg-amber-500/90' },
  { value: 'send_telegram', label: 'Telegram xabar', icon: MessageSquare, color: 'bg-cyan-500/90' },
  { value: 'wait', label: 'Kutish', icon: Clock, color: 'bg-slate-500/90' },
  { value: 'condition', label: 'Shart', icon: GitBranch, color: 'bg-violet-500/90' },
  { value: 'assign_user', label: 'Xodimga biriktirish', icon: User, color: 'bg-emerald-500/90' },
  { value: 'update_status', label: 'Status o\'zgartirish', icon: Settings, color: 'bg-orange-500/90' },
]

export default function WorkflowBuilder() {
  const { confirmAsync } = useConfirmDialog()
  const { data, isLoading } = useSWR('/api/workflows', fetcher)
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [editingWorkflow, setEditingWorkflow] = useState<Workflow | null>(null)
  const [saving, setSaving] = useState(false)
  
  const [form, setForm] = useState({
    name: '',
    description: '',
    triggerType: 'deal_created',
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
      setNodes(editingWorkflow.nodes || [])
    } else {
      setForm({ name: '', description: '', triggerType: 'deal_created' })
      setNodes([])
    }
  }, [editingWorkflow])

  const addNode = (type: string) => {
    const newNode: WorkflowNode = {
      id: `node_${Date.now()}`,
      type,
      config: {},
      position: { x: 200, y: nodes.length * 100 + 100 },
      nextNodes: [],
    }
    setNodes([...nodes, newNode])
  }

  const removeNode = (nodeId: string) => {
    setNodes(nodes.filter(n => n.id !== nodeId))
    setNodes(prev => prev.map(n => ({
      ...n,
      nextNodes: n.nextNodes.filter(id => id !== nodeId)
    })))
    if (selectedNode === nodeId) setSelectedNode(null)
  }

  const updateNodeConfig = (nodeId: string, config: JsonObject) => {
    setNodes(nodes.map(n => 
      n.id === nodeId ? { ...n, config: { ...n.config, ...config } } : n
    ))
  }

  const handleSave = async () => {
    if (!form.name.trim()) {
      toast.error('Workflow nomi kiritilishi kerak')
      return
    }
    
    setSaving(true)
    try {
      if (editingWorkflow) {
        await api.request(`/api/workflows?id=${editingWorkflow.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: form.name,
            description: form.description || null,
            trigger: { type: form.triggerType },
          }),
        })

        await api.request(`/api/workflows?id=${editingWorkflow.id}&action=nodes`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ nodes }),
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
            nodes,
          }),
        })
        toast.success('Workflow yaratildi')
      }
      
      mutate('/api/workflows')
      setIsDialogOpen(false)
      setEditingWorkflow(null)
    } catch {
      toast.error('Xatolik yuz berdi')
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
    } catch {
      toast.error('Xatolik yuz berdi')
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
    } catch {
      toast.error('Xatolik yuz berdi')
    }
  }

  const workflows: Workflow[] = data?.workflows || []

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
        ) : workflows.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground">
            <Zap className="w-12 h-12 mx-auto mb-4 opacity-20" />
            <p>Workflow'lar topilmadi</p>
            <p className="text-sm">Yangi workflow yaratib, jarayonlarni avtomatlashtirishni boshlang</p>
          </div>
        ) : (
          <div className="grid gap-3">
            {workflows.map((workflow) => {
              const TriggerIcon = TRIGGER_TYPES.find(t => t.value === workflow.trigger.type)?.icon || Zap
              
              return (
                <div
                  key={workflow.id}
                  className="flex items-center justify-between p-4 border rounded-lg hover:bg-muted/50"
                >
                  <div className="flex items-center gap-4">
                    <div
                      className={cn(
                        "flex h-10 w-10 items-center justify-center rounded-full border",
                        workflow.isActive
                          ? "border-emerald-500/30 bg-emerald-500/10"
                          : "border-border bg-muted/60"
                      )}
                    >
                      <TriggerIcon className={cn(
                        "w-5 h-5",
                        workflow.isActive ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"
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
                        <p className="text-sm text-muted-foreground">{workflow.description}</p>
                      )}
                      <div className="flex items-center gap-3 mt-1 text-xs text-muted-foreground">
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
                    placeholder="Yangi talaba kelib tushganda..."
                  />
                </div>
                <div className="space-y-2">
                  <Label>Trigger (Boshlang'ich hodisa)</Label>
                  <Select value={form.triggerType} onValueChange={(v) => setForm({ ...form, triggerType: v })}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TRIGGER_TYPES.map(t => (
                        <SelectItem key={t.value} value={t.value}>
                          <div className="flex items-center gap-2">
                            <t.icon className="w-4 h-4" />
                            {t.label}
                          </div>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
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
                  <div className="flex gap-2">
                    {NODE_TYPES.slice(0, 4).map(nodeType => (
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
                  <div className="flex-1 border rounded-lg p-4 bg-muted/30">
                    {nodes.length === 0 ? (
                      <div className="h-full flex items-center justify-center text-muted-foreground text-sm">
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
                                onClick={() => setSelectedNode(node.id)}
                              >
                                <div className={cn("w-8 h-8 rounded flex items-center justify-center text-white", nodeType?.color || 'bg-gray-500')}>
                                  <Icon className="w-4 h-4" />
                                </div>
<div className="flex-1">
                                    <p className="font-medium text-sm">{nodeType?.label || node.type}</p>
                                    {node.config.message ? (
                                      <p className="text-xs text-muted-foreground truncate">
                                        {String(node.config.message).substring(0, 30)}...
                                      </p>
                                    ) : null}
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
                                  <ArrowRight className="w-4 h-4 text-muted-foreground rotate-90" />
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
