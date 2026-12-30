'use client'

import { Plus, Trash2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { SCRIPT_NODE_TYPES, type ScriptNodeDraft } from './types'

interface SalesScriptNodeEditorProps {
  node: ScriptNodeDraft
  nodes: ScriptNodeDraft[]
  onChange: (node: ScriptNodeDraft) => void
  onRemove: () => void
  disabled?: boolean
}

const NODE_TYPE_LABELS: Record<(typeof SCRIPT_NODE_TYPES)[number], string> = {
  question: 'Savol',
  instruction: "Ko'rsatma",
  objection_handler: "E'tirozga javob",
  close: 'Yopish',
}

export function SalesScriptNodeEditor({
  node,
  nodes,
  onChange,
  onRemove,
  disabled = false,
}: SalesScriptNodeEditorProps) {
  const availableNodes = nodes.filter((item) => item.id !== node.id)
  const nodeLabel = (item: ScriptNodeDraft) => item.title.trim() || `${nodes.indexOf(item) + 1}-qadam`

  const updateNode = (patch: Partial<ScriptNodeDraft>) => {
    onChange({ ...node, ...patch })
  }

  // Variantlar bazada id'siz saqlanadi, shuning uchun ular tartib raqami bilan ajratiladi
  const updateOption = (optionIndex: number, patch: { label?: string; nextNodeId?: string }) => {
    updateNode({
      options: node.options.map((option, index) =>
        index === optionIndex
          ? {
              ...option,
              ...(patch.label !== undefined ? { label: patch.label } : {}),
              ...(patch.nextNodeId !== undefined ? { nextNodeId: patch.nextNodeId || undefined } : {}),
            }
          : option
      ),
    })
  }

  return (
    <div className="space-y-4 rounded-lg border border-border p-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-neutral-950 dark:text-neutral-50">{node.title.trim() || 'Yangi qadam'}</p>
        <Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={onRemove} disabled={disabled}>
          <Trash2 className="h-4 w-4" />
          <span className="ml-2">O'chirish</span>
        </Button>
      </div>

      <div className="grid gap-4 md:grid-cols-4">
        <div className="space-y-1">
          <Label>Turi</Label>
          <Select value={node.type} onValueChange={(value) => updateNode({ type: value as ScriptNodeDraft['type'] })} disabled={disabled}>
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Turini tanlang" />
            </SelectTrigger>
            <SelectContent>
              {SCRIPT_NODE_TYPES.map((type) => (
                <SelectItem key={type} value={type}>
                  {NODE_TYPE_LABELS[type]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label>Oldingi qadam</Label>
          <Select value={node.parentId ?? 'root'} onValueChange={(value) => updateNode({ parentId: value === 'root' ? null : value })} disabled={disabled}>
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Boshlanish" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="root">Boshlanish</SelectItem>
              {availableNodes.map((candidate) => (
                <SelectItem key={candidate.id} value={candidate.id}>
                  {nodeLabel(candidate)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label>Tartib</Label>
          <Input
            type="number"
            value={node.order}
            disabled={disabled}
            onChange={(event) => updateNode({ order: Math.trunc(Number(event.target.value)) })}
          />
        </div>
        <div className="space-y-1">
          <Label>Taglar</Label>
          {/* Matn faqat maydondan chiqqanda ajratiladi, aks holda yozilgan vergul va bo'shliq o'chib ketadi */}
          <Input
            key={node.tags.join(',')}
            defaultValue={node.tags.join(', ')}
            disabled={disabled}
            onBlur={(event) =>
              updateNode({
                tags: event.target.value
                  .split(',')
                  .map((tag) => tag.trim())
                  .filter(Boolean),
              })
            }
            placeholder="cold, qualified"
          />
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-1">
          <Label>Sarlavha</Label>
          <Input value={node.title} disabled={disabled} onChange={(event) => updateNode({ title: event.target.value })} placeholder="Qadam sarlavhasi" />
        </div>
        <div className="space-y-1">
          <Label>Kontent</Label>
          <Textarea
            className="min-h-[120px]"
            value={node.content}
            disabled={disabled}
            onChange={(event) => updateNode({ content: event.target.value })}
            placeholder="Operatorga ko'rsatma yoki savol matni"
          />
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-neutral-950 dark:text-neutral-50">Javob variantlari</p>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">Tanlovli savollar uchun keyingi yo'nalishlar.</p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            onClick={() =>
              updateNode({
                options: [
                  ...node.options,
                  { label: '', nextNodeId: undefined },
                ],
              })
            }
          >
            <Plus className="h-4 w-4" />
            <span className="ml-2">Variant qo'shish</span>
          </Button>
        </div>

        <div className="space-y-3">
          {node.options.length === 0 ? (
            <div className="rounded-md border border-dashed border-border px-3 py-4 text-xs text-neutral-500 dark:text-neutral-400">
              Variantlar yo'q. Kerak bo'lsa qo'shing.
            </div>
          ) : (
            node.options.map((option, index) => (
              <div key={index} className="grid gap-3 rounded-md border border-border/70 p-3 md:grid-cols-[1fr_1fr_auto]">
                <div className="space-y-1">
                  <Label>{index + 1}. variant</Label>
                  <Input
                    value={option.label}
                    disabled={disabled}
                    onChange={(event) => updateOption(index, { label: event.target.value })}
                    placeholder="Masalan: Narxni so'radi"
                  />
                </div>
                <div className="space-y-1">
                  <Label>Keyingi tugun</Label>
                  <Select
                    value={option.nextNodeId ?? 'none'}
                    disabled={disabled}
                    onValueChange={(value) => updateOption(index, { nextNodeId: value === 'none' ? '' : value })}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Keyingi tugunni tanlang" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Tanlanmagan</SelectItem>
                      {availableNodes.map((candidate) => (
                        <SelectItem key={candidate.id} value={candidate.id}>
                          {nodeLabel(candidate)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex items-end">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-destructive"
                    disabled={disabled}
                    onClick={() => updateNode({ options: node.options.filter((_, itemIndex) => itemIndex !== index) })}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
