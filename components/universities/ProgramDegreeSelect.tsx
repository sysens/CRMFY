'use client'

import { useMemo, useState } from 'react'
import { Check, ChevronDown, Loader2, Pencil, Plus, Trash2, X } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

import type { ProgramDegreeOption } from './types'

interface ProgramDegreeSelectProps {
  options: ProgramDegreeOption[]
  value: string[]
  multiple?: boolean
  disabled?: boolean
  placeholder?: string
  className?: string
  onChange: (value: string[]) => void
  onCreateOption?: (name: string) => Promise<ProgramDegreeOption | null>
  onUpdateOption?: (id: string, name: string) => Promise<ProgramDegreeOption | null>
  onDeleteOption?: (id: string) => Promise<boolean>
}

function normalizeOptionName(value: string): string {
  return value.trim().toLocaleLowerCase()
}

export function ProgramDegreeSelect({
  options,
  value,
  multiple = false,
  disabled = false,
  placeholder = 'Darajani tanlang',
  className,
  onChange,
  onCreateOption,
  onUpdateOption,
  onDeleteOption,
}: ProgramDegreeSelectProps) {
  const [open, setOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const [newOptionName, setNewOptionName] = useState('')
  const [editingOptionId, setEditingOptionId] = useState<string | null>(null)
  const [editingOptionName, setEditingOptionName] = useState('')
  const [savingOptionId, setSavingOptionId] = useState<string | null>(null)
  const [deletingOptionId, setDeletingOptionId] = useState<string | null>(null)

  const selectedNames = useMemo(() => {
    const allowed = new Set(options.map((option) => normalizeOptionName(option.name)))
    return value.filter((item) => allowed.has(normalizeOptionName(item)))
  }, [options, value])

  const triggerLabel = useMemo(() => {
    if (selectedNames.length === 0) {
      return placeholder
    }

    if (multiple) {
      return selectedNames.join(', ')
    }

    return selectedNames[0] ?? placeholder
  }, [multiple, placeholder, selectedNames])

  const resetCreateState = () => {
    setCreating(false)
    setNewOptionName('')
  }

  const resetEditState = () => {
    setEditingOptionId(null)
    setEditingOptionName('')
  }

  const toggleSelection = (optionName: string) => {
    if (disabled) {
      return
    }

    if (multiple) {
      const normalizedTarget = normalizeOptionName(optionName)
      const hasOption = selectedNames.some((item) => normalizeOptionName(item) === normalizedTarget)

      if (hasOption) {
        onChange(
          selectedNames.filter((item) => normalizeOptionName(item) !== normalizedTarget)
        )
        return
      }

      onChange([...selectedNames, optionName])
      return
    }

    onChange([optionName])
    setOpen(false)
  }

  const handleCreate = async () => {
    if (!onCreateOption) {
      return
    }

    const created = await onCreateOption(newOptionName)
    if (!created) {
      return
    }

    onChange(multiple ? [...selectedNames, created.name] : [created.name])
    resetCreateState()
  }

  const handleRename = async (option: ProgramDegreeOption) => {
    if (!onUpdateOption) {
      return
    }

    setSavingOptionId(option.id)
    const updated = await onUpdateOption(option.id, editingOptionName)
    setSavingOptionId(null)

    if (!updated) {
      return
    }

    const normalizedCurrent = normalizeOptionName(option.name)
    const nextValue = selectedNames.map((item) =>
      normalizeOptionName(item) === normalizedCurrent ? updated.name : item
    )
    onChange(nextValue)
    resetEditState()
  }

  const handleDelete = async (option: ProgramDegreeOption) => {
    if (!onDeleteOption) {
      return
    }

    setDeletingOptionId(option.id)
    const isDeleted = await onDeleteOption(option.id)
    setDeletingOptionId(null)

    if (!isDeleted) {
      return
    }

    onChange(
      selectedNames.filter(
        (item) => normalizeOptionName(item) !== normalizeOptionName(option.name)
      )
    )

    if (editingOptionId === option.id) {
      resetEditState()
    }
  }

  const canManage = Boolean(onCreateOption && onUpdateOption && onDeleteOption)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          className={cn(
            'h-10 w-full justify-between font-normal',
            selectedNames.length === 0 && 'text-muted-foreground',
            className
          )}
        >
          <span className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
            {multiple && selectedNames.length > 1 ? (
              <Badge variant="secondary" className="shrink-0">
                {selectedNames.length}
              </Badge>
            ) : null}
            <span className="truncate">{triggerLabel}</span>
          </span>
          <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[340px] p-0">
        <div className="border-b border-border px-4 py-3">
          <p className="text-sm font-medium text-foreground">Darajalar</p>
          <p className="text-xs text-muted-foreground">
            Tanlang, tahrirlang yoki yangi daraja qo'shing.
          </p>
        </div>

        <div className="max-h-72 space-y-2 overflow-y-auto p-3">
          {options.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">
              Hozircha daraja yo'q.
            </div>
          ) : (
            options.map((option) => {
              const isSelected = selectedNames.some(
                (item) => normalizeOptionName(item) === normalizeOptionName(option.name)
              )
              const isEditing = editingOptionId === option.id

              if (isEditing) {
                return (
                  <div key={option.id} className="rounded-lg border border-border p-2">
                    <div className="flex gap-2">
                      <Input
                        value={editingOptionName}
                        onChange={(event) => setEditingOptionName(event.target.value)}
                        placeholder="Daraja nomi"
                        disabled={savingOptionId === option.id}
                      />
                      <Button
                        type="button"
                        size="sm"
                        disabled={savingOptionId === option.id}
                        onClick={() => void handleRename(option)}
                      >
                        {savingOptionId === option.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          'Saqlash'
                        )}
                      </Button>
                      <Button type="button" size="sm" variant="ghost" onClick={resetEditState}>
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                )
              }

              return (
                <div
                  key={option.id}
                  className={cn(
                    'flex items-center gap-2 rounded-lg border border-border px-3 py-2',
                    isSelected && 'border-primary/40 bg-primary/5'
                  )}
                >
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    onClick={() => toggleSelection(option.name)}
                    disabled={disabled}
                  >
                    {multiple ? (
                      <Checkbox
                        checked={isSelected}
                        onCheckedChange={() => toggleSelection(option.name)}
                        disabled={disabled}
                      />
                    ) : (
                      <span
                        className={cn(
                          'flex h-4 w-4 items-center justify-center rounded-full border',
                          isSelected && 'border-primary bg-primary text-primary-foreground'
                        )}
                      >
                        {isSelected ? <Check className="h-3 w-3" /> : null}
                      </span>
                    )}
                    <span className="truncate text-sm text-foreground">{option.name}</span>
                  </button>

                  {canManage ? (
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        onClick={() => {
                          setEditingOptionId(option.id)
                          setEditingOptionName(option.name)
                          setCreating(false)
                        }}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8 text-destructive hover:text-destructive"
                        disabled={deletingOptionId === option.id}
                        onClick={() => void handleDelete(option)}
                      >
                        {deletingOptionId === option.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Trash2 className="h-4 w-4" />
                        )}
                      </Button>
                    </div>
                  ) : null}
                </div>
              )
            })
          )}
        </div>

        {canManage ? (
          <div className="border-t border-border p-3">
            {creating ? (
              <div className="flex gap-2">
                <Input
                  value={newOptionName}
                  onChange={(event) => setNewOptionName(event.target.value)}
                  placeholder="Yangi daraja nomi"
                />
                <Button type="button" size="sm" onClick={() => void handleCreate()}>
                  Saqlash
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={resetCreateState}>
                  Bekor
                </Button>
              </div>
            ) : (
              <Button
                type="button"
                variant="ghost"
                className="w-full justify-start"
                onClick={() => {
                  setCreating(true)
                  resetEditState()
                }}
              >
                <Plus className="mr-2 h-4 w-4" />
                Yangi +
              </Button>
            )}
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  )
}
