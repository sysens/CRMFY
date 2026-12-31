'use client'

import { Check } from 'lucide-react'
import { RadioGroup } from 'radix-ui'

import { cn } from '@/lib/utils'
import {
  INDUSTRY_PRESETS,
  WORKSPACE_MODULES,
  type WorkspaceModuleKey,
} from '@/lib/shared/workspace-modules'

interface IndustryPresetPickerProps {
  value: string
  onChange: (value: string) => void
  disabled?: boolean
  /** Preset tarkibidagi modullarni karta ichida ko'rsatish */
  showModules?: boolean
  className?: string
}

/** Sanoat (industry) presetlarini kartalar ko'rinishida tanlash. */
export function IndustryPresetPicker({
  value,
  onChange,
  disabled = false,
  showModules = true,
  className,
}: IndustryPresetPickerProps) {
  return (
    <RadioGroup.Root
      value={value}
      onValueChange={onChange}
      disabled={disabled}
      aria-label="Soha"
      className={cn('grid gap-2 sm:grid-cols-2', className)}
    >
      {INDUSTRY_PRESETS.map((preset) => {
        const isSelected = preset.key === value
        const presetModules: readonly WorkspaceModuleKey[] = preset.modules
        const moduleLabels = presetModules.map((moduleKey) => WORKSPACE_MODULES[moduleKey].label)

        return (
          <RadioGroup.Item
            key={preset.key}
            value={preset.key}
            className={cn(
              'relative flex flex-col items-start gap-1 rounded-lg border p-3 text-left transition-colors',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40',
              'disabled:cursor-not-allowed disabled:opacity-60',
              isSelected
                ? 'border-primary bg-primary/5'
                : 'border-border hover:border-primary/50 hover:bg-neutral-100 dark:hover:bg-neutral-900'
            )}
          >
            {isSelected ? (
              <span className="absolute right-2.5 top-2.5 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-white">
                <Check className="h-3 w-3" />
              </span>
            ) : null}
            <span className="pr-6 text-sm font-medium text-neutral-950 dark:text-neutral-50">{preset.label}</span>
            <span className="text-xs text-neutral-500 dark:text-neutral-400">{preset.description}</span>
            {showModules && moduleLabels.length > 0 ? (
              <span className="mt-1 text-[11px] text-primary-strong">
                Modullar: {moduleLabels.join(', ')}
              </span>
            ) : null}
          </RadioGroup.Item>
        )
      })}
    </RadioGroup.Root>
  )
}
