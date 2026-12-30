'use client'

import { useMemo, useState, type KeyboardEvent } from 'react'
import { Check, ChevronsUpDown, Loader2, Pencil, Plus, Trash2, X } from 'lucide-react'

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
  id?: string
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

/** cmdk Enter, Home va o'qlarni ushlab, ro'yxatda belgilangan darajani tanlab yuboradi */
function keepKeysFromCommand(event: KeyboardEvent) {
  event.stopPropagation()
}

export function ProgramDegreeSelect({
  id,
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
  const [savingNewOption, setSavingNewOption] = useState(false)
  const [editingOptionId, setEditingOptionId] = useState<string | null>(null)
  const [editingOptionName, setEditingOptionName] = useState('')
  const [savingOptionId, setSavingOptionId] = useState<string | null>(null)
  const [deletingOptionId, setDeletingOptionId] = useState<string | null>(null)

  const selectedNames = useMemo(() => {
    const allowed = new Set(options.map((option) => normalizeOptionName(option.name)))
    return value.filter((item) => allowed.has(normalizeOptionName(item)))
  }, [options, value])

  const allSelected = useMemo(
    () => options.length > 0 && selectedNames.length === options.length,
    [options.length, selectedNames.length]
  )

  const triggerLabel = useMemo(() => {
    if (selectedNames.length === 0) {
      return placeholder
    }

    if (multiple) {
      return `${selectedNames.length} ta daraja tanlandi`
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
    if (!onCreateOption || savingNewOption) {
      return
    }

    setSavingNewOption(true)
    const created = await onCreateOption(newOptionName)
    setSavingNewOption(false)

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

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          className={cn(
            'h-9 w-full justify-between px-3 text-sm font-normal shadow-none',
            selectedNames.length === 0 && 'text-neutral-500 dark:text-neutral-400',
            className
          )}
        >
          <span className="truncate">{triggerLabel}</span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[300px] overflow-hidden p-0 sm:w-[320px]">
        <Command>
          <CommandInput className="h-9" placeholder="Darajalarni qidirish..." />
          <div
            className="max-h-65 overflow-y-auto overscroll-contain"
            onWheel={(event) => {
              event.preventDefault()
              event.stopPropagation()
              event.currentTarget.scrollTop += event.deltaY
            }}
          >
            <CommandList className="max-h-none overflow-visible">
              <CommandEmpty>Daraja topilmadi.</CommandEmpty>
              {multiple ? (
                <CommandGroup>
                  <CommandItem
                    value="select-all"
                    className="px-2 py-1.5 text-sm"
                    onSelect={() => {
                      if (allSelected) {
                        onChange([])
                      } else {
                        onChange(options.map((option) => option.name))
                      }
                    }}
                  >
                    <Check
                      className={cn(
                        'mr-2 h-4 w-4',
                        allSelected ? 'opacity-100' : 'opacity-0'
                      )}
                    />
                    <span>Barchasini tanlash</span>
                  </CommandItem>
                </CommandGroup>
              ) : null}
              {multiple ? <CommandSeparator /> : null}
              <CommandGroup heading="Darajalar" className="px-1.5 py-1">
                {options.map((option) => {
                  const isSelected = selectedNames.some(
                    (item) => normalizeOptionName(item) === normalizeOptionName(option.name)
                  )
                  const isEditing = editingOptionId === option.id

                  if (isEditing) {
                    return (
                      <div
                        key={option.id}
                        className="mb-1 rounded-md border border-border p-1.5"
                        onKeyDown={keepKeysFromCommand}
                      >
                        <div className="flex items-center gap-2">
                          <Input
                            autoFocus
                            className="h-8"
                            value={editingOptionName}
                            onChange={(event) => setEditingOptionName(event.target.value)}
                            onKeyDown={(event) => {
                              if (event.key !== 'Enter') return
                              event.preventDefault()
                              void handleRename(option)
                            }}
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
                          <Button type="button" size="icon" variant="ghost" aria-label="Bekor qilish" onClick={resetEditState}>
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
                      className="rounded-md px-2 py-1.5 text-sm"
                    >
                      <Check
                        className={cn(
                          'mr-2 h-4 w-4 shrink-0',
                          isSelected ? 'opacity-100' : 'opacity-0'
                        )}
                      />
                      <span className="min-w-0 flex-1 truncate">{option.name}</span>

                      <div
                        className="ml-2 flex shrink-0 items-center gap-1"
                        onKeyDown={keepKeysFromCommand}
                      >
                        {onUpdateOption ? (
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-6 w-6"
                            aria-label={`${option.name}: nomini o'zgartirish`}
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
                        ) : null}
                        {onDeleteOption ? (
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-6 w-6 text-destructive hover:text-destructive"
                            aria-label={`${option.name}: o'chirish`}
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
                        ) : null}
                      </div>
                    </CommandItem>
                  )
                })}
              </CommandGroup>

              {onCreateOption ? (
                <>
                  <CommandSeparator />
                  <div className="p-1.5" onKeyDown={keepKeysFromCommand}>
                    {creating ? (
                      <div className="space-y-2 rounded-md border border-border p-1.5">
                        <Input
                          autoFocus
                          className="h-8"
                          value={newOptionName}
                          onChange={(event) => setNewOptionName(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key !== 'Enter') return
                            event.preventDefault()
                            void handleCreate()
                          }}
                          placeholder="Yangi daraja nomi"
                        />
                        <div className="flex items-center justify-end gap-2">
                          <Button type="button" size="sm" variant="ghost" onClick={resetCreateState}>
                            Bekor
                          </Button>
                          <Button type="button" size="sm" disabled={savingNewOption} onClick={() => void handleCreate()}>
                            Saqlash
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <Button
                        type="button"
                        variant="ghost"
                        className="h-8 w-full justify-start px-2 text-sm"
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
          </div>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
