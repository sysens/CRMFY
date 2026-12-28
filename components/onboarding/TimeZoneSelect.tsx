'use client'

import { useMemo, useState } from 'react'
import { Search } from 'lucide-react'

import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { filterTimeZones, getSupportedTimeZones } from './localization-options'

interface TimeZoneSelectProps {
  id?: string
  value: string
  onChange: (value: string) => void
  disabled?: boolean
}

/** Qidiruv filtri bilan IANA timezone tanlash. */
export function TimeZoneSelect({ id, value, onChange, disabled = false }: TimeZoneSelectProps) {
  const [query, setQuery] = useState('')
  const allTimeZones = useMemo(() => getSupportedTimeZones(), [])

  const options = useMemo(() => {
    const filtered = filterTimeZones(allTimeZones, query)
    // Joriy qiymat filtrdan qat'i nazar ro'yxatda bo'lishi kerak — aks holda Select uni ko'rsatmaydi
    return value && !filtered.includes(value) ? [value, ...filtered] : filtered
  }, [allTimeZones, query, value])

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500 dark:text-neutral-400" />
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            // Forma ichida Enter qidiruv maydonidan formani yubormasin
            if (event.key === 'Enter') event.preventDefault()
          }}
          placeholder="Timezone qidirish (masalan: Tashkent)"
          className="pl-8"
          disabled={disabled}
          aria-label="Timezone qidirish"
        />
      </div>
      <Select value={value} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue placeholder="Timezone tanlang" />
        </SelectTrigger>
        <SelectContent>
          {options.length === 0 ? (
            <div className="px-2 py-2 text-sm text-white/70">Hech narsa topilmadi</div>
          ) : (
            options.map((timeZone) => (
              <SelectItem key={timeZone} value={timeZone}>
                {timeZone.replace(/_/g, ' ')}
              </SelectItem>
            ))
          )}
        </SelectContent>
      </Select>
    </div>
  )
}
