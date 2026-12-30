"use client"

import { RotateCcw, Search, SlidersHorizontal } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Slider } from "@/components/ui/slider"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Switch } from "@/components/ui/switch"
import type {
  TuitionRange,
  UniversityFilterOption,
  UniversityFilterOptions,
  UniversityFilters,
} from "./university-filter-utils"
import { ALL_UNIVERSITY_FILTER_VALUE } from "./university-filter-utils"

interface UniversitiesFilterPanelProps {
  filters: UniversityFilters
  options: UniversityFilterOptions
  resultLabel?: string
  onChange: (filters: UniversityFilters) => void
  onReset: () => void
}

interface SelectFilterProps {
  label: string
  value: string
  allLabel: string
  options: UniversityFilterOption[]
  onChange: (value: string) => void
}

function formatFee(value: number, currency: string): string {
  return `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(value)} ${currency}`
}

function getSliderStep(range: TuitionRange): number {
  const distance = Math.max(range[1] - range[0], 1)
  return Math.max(100, Math.round(distance / 100))
}

function SelectFilter({ allLabel, label, onChange, options, value }: SelectFilterProps) {
  return (
    <div className="space-y-2">
      <Label className="text-sm font-semibold text-neutral-950 dark:text-neutral-50">{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger aria-label={label} className="h-10 w-full rounded-xl bg-neutral-50/80 dark:bg-neutral-950/80 px-3">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL_UNIVERSITY_FILTER_VALUE}>{allLabel}</SelectItem>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

export function UniversitiesFilterPanel({
  filters,
  onChange,
  onReset,
  options,
  resultLabel,
}: UniversitiesFilterPanelProps) {
  const sliderStep = getSliderStep(options.feeBounds)

  const updateFilters = (patch: Partial<UniversityFilters>) => {
    onChange({ ...filters, ...patch })
  }

  return (
    <aside className="flex max-h-[calc(100vh-6rem)] flex-col overflow-hidden rounded-2xl border border-border bg-neutral-50/85 dark:bg-neutral-900/65 p-5 shadow-sm lg:sticky lg:top-0">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <SlidersHorizontal className="size-5" />
          </span>
          <div>
            <h2 className="text-lg font-semibold">Filtrlar</h2>
            <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
              {resultLabel ?? `${options.matchedProgramCount} ta dastur topildi`}
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="text-neutral-500 dark:text-neutral-400 hover:text-destructive"
          onClick={onReset}
          aria-label="Filtrlarni tozalash"
        >
          <RotateCcw className="size-4" />
        </Button>
      </div>

      <Separator className="my-5" />

      <ScrollArea className="min-h-0 flex-1 pr-3">
        <div className="space-y-5 pr-1">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-neutral-500 dark:text-neutral-400" />
            <Input
              value={filters.search}
              onChange={(event) => updateFilters({ search: event.target.value })}
              placeholder="Universitet yoki dastur qidirish"
              className="h-10 rounded-xl bg-neutral-50/80 dark:bg-neutral-950/80 pl-9"
            />
          </div>

          <Separator />

          <div className="space-y-4">
            <div>
              <div className="flex items-center justify-between gap-3">
                <Label className="text-sm font-semibold text-neutral-950 dark:text-neutral-50">To&apos;lov oralig&apos;i</Label>
                {options.currencies.length > 1 ? (
                  <Select
                    value={filters.currency}
                    onValueChange={(currency) => updateFilters({ currency, tuitionRange: options.feeBounds })}
                  >
                    <SelectTrigger aria-label="To'lov valyutasi" className="h-8 w-24 rounded-lg px-2 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {options.currencies.map((currency) => (
                        <SelectItem key={currency} value={currency}>
                          {currency}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : null}
              </div>
              <Slider
                aria-label="To'lov oralig'i"
                className="mt-4"
                max={options.feeBounds[1]}
                min={options.feeBounds[0]}
                onValueChange={(value) => updateFilters({ tuitionRange: [value[0] ?? 0, value[1] ?? 0] })}
                step={sliderStep}
                value={filters.tuitionRange}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">Min</Label>
                <div className="rounded-xl border border-input bg-neutral-50/80 dark:bg-neutral-950/80 px-3 py-2 text-sm tabular-nums">
                  {formatFee(filters.tuitionRange[0], filters.currency)}
                </div>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">Maks</Label>
                <div className="rounded-xl border border-input bg-neutral-50/80 dark:bg-neutral-950/80 px-3 py-2 text-sm tabular-nums">
                  {formatFee(filters.tuitionRange[1], filters.currency)}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <Switch
                checked={filters.onlyActivePrograms}
                onCheckedChange={(checked) => updateFilters({ onlyActivePrograms: checked })}
                aria-label="Faqat faol dasturlar"
              />
              <Label className="text-sm font-medium text-neutral-500 dark:text-neutral-400">Faqat faol dasturlar</Label>
            </div>
          </div>

          <Separator />

          <SelectFilter
            label="Universitet"
            value={filters.universityId}
            allLabel="Barcha universitetlar"
            options={options.universities}
            onChange={(value) => updateFilters({ universityId: value })}
          />

          <SelectFilter
            label="Fakultetlar"
            value={filters.faculty}
            allLabel="Barcha fakultetlar"
            options={options.faculties}
            onChange={(value) => updateFilters({ faculty: value })}
          />

          <SelectFilter
            label="Daraja turi"
            value={filters.degree}
            allLabel="Barcha darajalar"
            options={options.degrees}
            onChange={(value) => updateFilters({ degree: value })}
          />

          <SelectFilter
            label="Tillar"
            value={filters.language}
            allLabel="Barcha tillar"
            options={options.languages}
            onChange={(value) => updateFilters({ language: value })}
          />

          <SelectFilter
            label="Muddat"
            value={filters.durationYears}
            allLabel="Istalgan muddat"
            options={options.durations}
            onChange={(value) => updateFilters({ durationYears: value })}
          />
        </div>
      </ScrollArea>
    </aside>
  )
}
