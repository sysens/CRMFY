'use client'

import { useMemo, useState } from 'react'
import { Check, ChevronsUpDown, Loader2, Pencil, Plus, Trash2, X } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command'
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
  const [searchQuery, setSearchQuery] = useState('')

  const selectedNames = useMemo(() => {
    const allowed = new Set(options.map((option) => normalizeOptionName(option.name)))
    return value.filter((item) => allowed.has(normalizeOptionName(item)))
  }, [options, value])

  const triggerLabel = useMemo(() => {
    if (selectedNames.length === 0) {
      return placeholder
    }

    if (multiple) {
      if (selectedNames.length === 1) {
        return selectedNames[0] ?? placeholder
      }

      return `${selectedNames.length} ta daraja tanlandi`
    }

    return selectedNames[0] ?? placeholder
  }, [multiple, placeholder, selectedNames])

  const filteredOptions = useMemo(() => {
    const normalizedQuery = normalizeOptionName(searchQuery)
    if (!normalizedQuery) {
      return options
    }

    return options.filter((option) =>
      normalizeOptionName(option.name).includes(normalizedQuery)
    )
  }, [options, searchQuery])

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
    setSearchQuery('')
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
          <span className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
            {multiple && selectedNames.length > 1 ? (
              <Badge variant="secondary" className="shrink-0 rounded-md">
                {selectedNames.length}
              </Badge>
            ) : null}
            <span className="truncate">{triggerLabel}</span>
          </span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[360px] p-0">
        <Command shouldFilter={false}>
          <CommandInput
            value={searchQuery}
            onValueChange={setSearchQuery}
            placeholder="Darajalarni qidirish..."
          />
          <CommandList className="max-h-[320px]">
            <CommandEmpty>Daraja topilmadi.</CommandEmpty>
            <CommandGroup heading="Darajalar" className="p-2">
              {filteredOptions.map((option) => {
                const isSelected = selectedNames.some(
                  (item) => normalizeOptionName(item) === normalizeOptionName(option.name)
                )
                const isEditing = editingOptionId === option.id

                if (isEditing) {
                  return (
                    <div key={option.id} className="mb-2 rounded-md border border-border p-2">
                      <div className="flex items-center gap-2">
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
                        <Button type="button" size="icon" variant="ghost" onClick={resetEditState}>
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  )
                }

                return (
                  <CommandItem
                    key={option.id}
                    value={option.name}
                    onSelect={() => toggleSelection(option.name)}
                    className={cn(
                      'mb-1 rounded-md border border-transparent px-3 py-2',
                      isSelected && 'border-primary/20 bg-primary/5'
                    )}
                  >
                    <span
                      className={cn(
                        'flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border border-border',
                        isSelected && 'border-primary bg-primary text-primary-foreground'
                      )}
                    >
                      {isSelected ? <Check className="h-3 w-3" /> : null}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{option.name}</span>

                    {canManage ? (
                      <div className="ml-2 flex shrink-0 items-center gap-1">
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7"
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={(event) => {
                            event.stopPropagation()
                            setEditingOptionId(option.id)
                            setEditingOptionName(option.name)
                            setCreating(false)
                          }}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 text-destructive hover:text-destructive"
                          disabled={deletingOptionId === option.id}
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={(event) => {
                            event.stopPropagation()
                            void handleDelete(option)
                          }}
                        >
                          {deletingOptionId === option.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                        </Button>
                      </div>
                    ) : null}
                  </CommandItem>
                )
              })}
            </CommandGroup>

            {canManage ? (
              <>
                <CommandSeparator />
                <div className="p-2">
                  {creating ? (
                    <div className="space-y-2 rounded-md border border-border p-2">
                      <Input
                        value={newOptionName}
                        onChange={(event) => setNewOptionName(event.target.value)}
                        placeholder="Yangi daraja nomi"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <Button type="button" size="sm" variant="ghost" onClick={resetCreateState}>
                          Bekor
                        </Button>
                        <Button type="button" size="sm" onClick={() => void handleCreate()}>
                          Saqlash
                        </Button>
                      </div>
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
              </>
            ) : null}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
