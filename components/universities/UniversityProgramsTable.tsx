'use client'

import { useMemo, useState } from 'react'
import { ArrowUpRight, GraduationCap, Globe, Languages } from 'lucide-react'

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { cn } from '@/lib/utils'
import type { Program, University } from './types'

interface UniversityProgramsTableProps {
  university: Pick<University, 'id' | 'name' | 'logoUrl' | 'faculties' | 'programs'>
  onApply?: (program: Program) => void
}

type SortKey = 'name' | 'tuitionLow' | 'tuitionHigh' | 'degree'

function formatCurrency(amount: number | null, currency: string): string {
  if (amount === null || amount === undefined) return '—'
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: currency || 'USD',
    maximumFractionDigits: 0,
  }).format(amount)
}

function languageLabel(slug: string): string {
  const key = slug.toLowerCase().trim()
  switch (key) {
    case 'tr':
    case 'turkish':
    case 'turkce':
      return 'Turkcha'
    case 'en':
    case 'english':
      return 'Inglizcha'
    case 'ru':
    case 'russian':
      return 'Ruscha'
    case 'uz':
    case 'uzbek':
      return "O'zbekcha"
    case 'de':
    case 'german':
      return 'Nemischa'
    case 'fr':
    case 'french':
      return 'Fransuzcha'
    default:
      return slug.charAt(0).toUpperCase() + slug.slice(1)
  }
}

function degreeLabel(slug: string, durationYears: number): { primary: string; secondary: string } {
  const key = slug.toLowerCase()
  const yearLabel = durationYears > 0 ? `${durationYears} yil` : ''
  if (key.includes('bach') || key === 'lisans' || key === 'undergraduate') {
    return { primary: 'Lisans', secondary: yearLabel }
  }
  if (key.includes('master') || key === 'mast' || key === 'yuksek_lisans') {
    return { primary: 'Magistratura', secondary: yearLabel }
  }
  if (key.includes('phd') || key === 'doktora' || key === 'doctorate') {
    return { primary: 'Doktorantura', secondary: yearLabel }
  }
  if (key.includes('assoc') || key === 'onlisans') {
    return { primary: 'Onlisans', secondary: yearLabel }
  }
  return { primary: slug.charAt(0).toUpperCase() + slug.slice(1), secondary: yearLabel }
}

export function UniversityProgramsTable({ university, onApply }: UniversityProgramsTableProps) {
  const [search, setSearch] = useState('')
  const [degreeFilter, setDegreeFilter] = useState<string>('all')
  const [languageFilter, setLanguageFilter] = useState<string>('all')
  const [sort, setSort] = useState<SortKey>('name')

  const facultyById = useMemo(() => {
    const map = new Map<string, string>()
    for (const faculty of university.faculties) map.set(faculty.id, faculty.name)
    return map
  }, [university.faculties])

  const degreeOptions = useMemo(() => {
    const set = new Set<string>()
    for (const program of university.programs) set.add(program.degree)
    return Array.from(set).sort()
  }, [university.programs])

  const languageOptions = useMemo(() => {
    const set = new Set<string>()
    for (const program of university.programs) set.add(program.language)
    return Array.from(set).sort()
  }, [university.programs])

  const filteredPrograms = useMemo(() => {
    const term = search.trim().toLowerCase()
    const list = university.programs.filter((program) => {
      if (degreeFilter !== 'all' && program.degree !== degreeFilter) return false
      if (languageFilter !== 'all' && program.language !== languageFilter) return false
      if (!term) return true
      const facultyName = (program.facultyId ? facultyById.get(program.facultyId) : '') ?? ''
      return (
        program.name.toLowerCase().includes(term) ||
        facultyName.toLowerCase().includes(term) ||
        program.degree.toLowerCase().includes(term)
      )
    })

    return list.sort((left, right) => {
      switch (sort) {
        case 'tuitionLow':
          return (left.tuitionFee ?? Number.POSITIVE_INFINITY) - (right.tuitionFee ?? Number.POSITIVE_INFINITY)
        case 'tuitionHigh':
          return (right.tuitionFee ?? -1) - (left.tuitionFee ?? -1)
        case 'degree':
          return left.degree.localeCompare(right.degree)
        case 'name':
        default:
          return left.name.localeCompare(right.name)
      }
    })
  }, [degreeFilter, facultyById, languageFilter, search, sort, university.programs])

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[240px]">
          <GraduationCap className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-neutral-500 dark:text-neutral-400" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Dastur, fakultet yoki daraja bo'yicha qidirish"
            className="h-9 pl-9"
          />
        </div>
        <Select value={degreeFilter} onValueChange={setDegreeFilter}>
          <SelectTrigger className="h-9 w-40">
            <SelectValue placeholder="Daraja" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Barcha darajalar</SelectItem>
            {degreeOptions.map((degree) => (
              <SelectItem key={degree} value={degree}>
                {degreeLabel(degree, 0).primary}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={languageFilter} onValueChange={setLanguageFilter}>
          <SelectTrigger className="h-9 w-40">
            <SelectValue placeholder="Til" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Barcha tillar</SelectItem>
            {languageOptions.map((lang) => (
              <SelectItem key={lang} value={lang}>
                {languageLabel(lang)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={sort} onValueChange={(value) => setSort(value as SortKey)}>
          <SelectTrigger className="h-9 w-44">
            <SelectValue placeholder="Saralash" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="name">Nomi (A-Z)</SelectItem>
            <SelectItem value="tuitionLow">Harç ücreti (arzon)</SelectItem>
            <SelectItem value="tuitionHigh">Harç ücreti (qimmat)</SelectItem>
            <SelectItem value="degree">Daraja</SelectItem>
          </SelectContent>
        </Select>
        <div className="ml-auto text-sm text-neutral-500 dark:text-neutral-400">
          Jami: <span className="font-semibold text-neutral-950 dark:text-neutral-50">{filteredPrograms.length}</span>
        </div>
      </div>

      <div className="rounded-xl border border-border/70 bg-neutral-50 dark:bg-neutral-900 overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="border-border/70 bg-neutral-100/40 hover:bg-neutral-100/40 dark:bg-neutral-900/60 dark:hover:bg-neutral-900/60">
              <TableHead className="text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                Universitet
              </TableHead>
              <TableHead className="text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                Dastur
              </TableHead>
              <TableHead className="text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                Daraja
              </TableHead>
              <TableHead className="text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                Harç ücreti
              </TableHead>
              <TableHead className="text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                Tillar
              </TableHead>
              <TableHead className="w-32" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredPrograms.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={6}
                  className="py-10 text-center text-sm text-neutral-500 dark:text-neutral-400"
                >
                  Filtr bo&apos;yicha dastur topilmadi.
                </TableCell>
              </TableRow>
            ) : (
              filteredPrograms.map((program) => {
                const facultyName = program.facultyId ? facultyById.get(program.facultyId) : null
                const degree = degreeLabel(program.degree, program.durationYears)
                return (
                  <TableRow
                    key={program.id}
                    className={cn(
                      'border-border/40 transition-colors',
                      'hover:bg-orange-500/5 dark:hover:bg-orange-500/10'
                    )}
                  >
                    <TableCell className="py-3">
                      <div className="flex items-center gap-3">
                        <Avatar className="size-9 shrink-0 ring-1 ring-border/60">
                          {university.logoUrl ? (
                            <AvatarImage src={university.logoUrl} alt={university.name} className="object-cover" />
                          ) : null}
                          <AvatarFallback className="bg-orange-500/15 text-xs font-bold text-orange-500">
                            {university.name.slice(0, 2).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-neutral-950 dark:text-neutral-50">
                            {university.name}
                          </div>
                          {facultyName ? (
                            <div className="truncate text-xs text-neutral-500 dark:text-neutral-400">
                              {facultyName}
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="py-3 text-sm text-neutral-950 dark:text-neutral-50">
                      <div className="font-medium">{program.name}</div>
                      {program.hasDiplomaThesis ? (
                        <div className="mt-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-500">
                          Diplom ishi bilan
                        </div>
                      ) : null}
                    </TableCell>
                    <TableCell className="py-3">
                      <div className="flex flex-col">
                        <span className="text-sm font-medium text-neutral-950 dark:text-neutral-50">
                          {degree.primary}
                        </span>
                        {degree.secondary ? (
                          <span className="text-xs text-neutral-500 dark:text-neutral-400">({degree.secondary})</span>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="py-3">
                      <div className="text-sm font-semibold text-emerald-500">
                        {formatCurrency(program.tuitionFee, program.currency)}
                      </div>
                    </TableCell>
                    <TableCell className="py-3">
                      <Badge
                        variant="outline"
                        className="gap-1 border-border/70 bg-neutral-100 text-xs font-medium text-neutral-950 dark:bg-neutral-800 dark:text-neutral-100"
                      >
                        <Languages className="size-3" />
                        {languageLabel(program.language)}
                      </Badge>
                    </TableCell>
                    <TableCell className="py-3 text-right">
                      <Button
                        size="sm"
                        className="h-8 rounded-lg bg-orange-500 px-3 text-xs font-semibold text-white hover:bg-orange-500/90"
                        onClick={() => onApply?.(program)}
                      >
                        <ArrowUpRight className="mr-1 size-3" />
                        Hozir ariza ber
                      </Button>
                    </TableCell>
                  </TableRow>
                )
              })
            )}
          </TableBody>
        </Table>
      </div>

      {!university.programs.some((p) => p.language) ? (
        <div className="rounded-lg border border-border/60 bg-neutral-100/40 px-4 py-3 text-xs text-neutral-500 dark:bg-neutral-900/60 dark:text-neutral-400">
          <Globe className="mr-1 inline size-3" /> Dasturlarda til ko&apos;rsatilmagan — bu ma&apos;lumotni qo&apos;shish uchun universitet karta orqali tahrirlang.
        </div>
      ) : null}
    </div>
  )
}
