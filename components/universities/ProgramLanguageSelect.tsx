'use client'

import { useEffect, useMemo, useState } from 'react'
import { Check, ChevronsUpDown, Plus } from 'lucide-react'

import { DEFAULT_PROGRAM_LANGUAGE, PROGRAM_LANGUAGE_OPTIONS } from './constants'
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
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { normalizeProgramLanguageSelection } from './program-group-utils'

interface ProgramLanguageSelectProps {
  value: string[]
  disabled?: boolean
  placeholder?: string
  className?: string
  onChange: (value: string[]) => void
}

function normalizeLanguageLabel(value: string): string {
  return value.trim().replace(/\s+/g, ' ')
}

function normalizeLanguageKey(value: string): string {
  return normalizeLanguageLabel(value).toLocaleLowerCase()
}

export function ProgramLanguageSelect({
  value,
  disabled = false,
  placeholder = 'Tillarni tanlang',
  className,
  onChange,
}: ProgramLanguageSelectProps) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [customOptions, setCustomOptions] = useState<string[]>([])

  const selectedValues = useMemo(
    () => normalizeProgramLanguageSelection(value),
    [value]
  )

  useEffect(() => {
    setCustomOptions((current) => {
      const nextValues = [...current]
      for (const selectedValue of selectedValues) {
        const normalizedKey = normalizeLanguageKey(selectedValue)
        const isDefaultOption = PROGRAM_LANGUAGE_OPTIONS.some(
          (option) => normalizeLanguageKey(option) === normalizedKey
        )
        const alreadyPresent = nextValues.some(
          (option) => normalizeLanguageKey(option) === normalizedKey
        )
        if (!isDefaultOption && !alreadyPresent) {
          nextValues.push(selectedValue)
        }
      }

      return normalizeProgramLanguageSelection(nextValues)
    })
  }, [selectedValues])

  const options = useMemo(
    () =>
      normalizeProgramLanguageSelection([
        ...PROGRAM_LANGUAGE_OPTIONS,
        ...customOptions,
      ]),
    [customOptions]
  )

  const allSelected = options.length > 0 && selectedValues.length === options.length
  const normalizedSearch = normalizeLanguageLabel(search)
  const canCreate =
    normalizedSearch.length > 0 &&
    !options.some((option) => normalizeLanguageKey(option) === normalizeLanguageKey(normalizedSearch))

  const triggerLabel = useMemo(() => {
    if (selectedValues.length === 0) {
      return placeholder
    }

    if (selectedValues.length === 1) {
      return selectedValues[0] ?? DEFAULT_PROGRAM_LANGUAGE
    }

    return `${selectedValues.length} ta til tanlandi`
  }, [placeholder, selectedValues])

  const toggleSelection = (language: string) => {
    const normalizedTarget = normalizeLanguageKey(language)
    const hasSelection = selectedValues.some(
      (valueItem) => normalizeLanguageKey(valueItem) === normalizedTarget
    )

    if (hasSelection) {
      const nextValue = selectedValues.filter(
        (valueItem) => normalizeLanguageKey(valueItem) !== normalizedTarget
      )
      onChange(nextValue.length > 0 ? nextValue : [DEFAULT_PROGRAM_LANGUAGE])
      return
    }

    onChange(normalizeProgramLanguageSelection([...selectedValues, language]))
  }

  const handleCreate = () => {
    if (!canCreate) {
      return
    }

    const createdLanguage = normalizedSearch
    setCustomOptions((current) =>
      normalizeProgramLanguageSelection([...current, createdLanguage])
    )
    onChange(normalizeProgramLanguageSelection([...selectedValues, createdLanguage]))
    setSearch('')
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          className={cn(
            'h-9 w-full justify-between px-3 text-sm font-normal shadow-none',
            selectedValues.length === 0 && 'text-muted-foreground',
            className
          )}
        >
          <span className="truncate">{triggerLabel}</span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[300px] overflow-hidden p-0 sm:w-[320px]">
        <Command>
          <CommandInput
            className="h-9"
            value={search}
            onValueChange={setSearch}
            placeholder="Til qidiring yoki yangi til yozing..."
          />
          <CommandList>
            <CommandEmpty>Til topilmadi.</CommandEmpty>
            <CommandGroup>
              <CommandItem
                value="select-all-languages"
                onSelect={() => {
                  if (allSelected) {
                    onChange([DEFAULT_PROGRAM_LANGUAGE])
                    return
                  }

                  onChange(options)
                }}
              >
                <Check className={cn('mr-2 size-4', allSelected ? 'opacity-100' : 'opacity-0')} />
                <span className="font-medium">Barchasini tanlash</span>
              </CommandItem>
              {canCreate ? (
                <CommandItem value={`create-${normalizedSearch}`} onSelect={handleCreate}>
                  <Plus className="mr-2 size-4" />
                  <span>{`"${normalizedSearch}" ni qo'shish`}</span>
                </CommandItem>
              ) : null}
            </CommandGroup>
            <CommandSeparator />
            <CommandGroup heading="Tillar">
              {options.map((language) => {
                const isSelected = selectedValues.some(
                  (valueItem) => normalizeLanguageKey(valueItem) === normalizeLanguageKey(language)
                )

                return (
                  <CommandItem
                    key={language}
                    value={language}
                    onSelect={() => toggleSelection(language)}
                  >
                    <Check className={cn('mr-2 size-4', isSelected ? 'opacity-100' : 'opacity-0')} />
                    <span>{language}</span>
                  </CommandItem>
                )
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
