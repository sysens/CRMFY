'use client'

import React from 'react'
import { Search, Archive } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { LeadSource } from './hooks/useContactsData'

interface ContactFiltersProps {
  search: string
  setSearch: (value: string) => void
  includeArchived: boolean
  setIncludeArchived: (value: boolean) => void
  selectedLeadSource: string
  setSelectedLeadSource: (value: string) => void
  leadSources: LeadSource[]
  total: number
}

export function ContactFilters({
  search,
  setSearch,
  includeArchived,
  setIncludeArchived,
  selectedLeadSource,
  setSelectedLeadSource,
  leadSources,
  total,
}: ContactFiltersProps) {
  return (
    <div className="flex items-center gap-6 h-full">
      <h2 className="font-bold text-foreground uppercase tracking-wide text-sm">RO'YXATLAR / KONTAKTLAR</h2>
      <Separator orientation="vertical" className="h-6" />
      <div className="relative group">
        <Search className="absolute left-0 top-1/2 -translate-y-1/2 text-muted-foreground group-hover:text-foreground transition-colors" size={18} />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Qidirish va filtr"
          className="pl-7 pr-4 py-1 text-sm bg-transparent border-none focus:outline-none focus:ring-0 placeholder-muted-foreground text-foreground w-64"
        />
      </div>
      <Separator orientation="vertical" className="h-6" />
      <div className="flex items-center gap-2">
        <Button
          variant={includeArchived ? 'default' : 'ghost'}
          size="sm"
          className="h-8 text-xs font-semibold gap-1.5"
          onClick={() => setIncludeArchived(!includeArchived)}
        >
          <Archive size={14} />
          {includeArchived ? 'BARCHA' : 'FAOL'}
        </Button>

        <Select value={selectedLeadSource} onValueChange={setSelectedLeadSource}>
          <SelectTrigger className="h-8 border-none bg-transparent text-xs font-semibold focus:ring-0 text-muted-foreground uppercase cursor-pointer w-[160px]">
            <SelectValue placeholder="BARCHA MANBALAR" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">BARCHA MANBALAR</SelectItem>
            {leadSources.map((s) => (
              <SelectItem key={s.id} value={s.id}>
                {s.name.toUpperCase()}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  )
}
