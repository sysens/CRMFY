'use client'

import { useState } from 'react'
import { Download, Loader2, Plus, Printer, X } from 'lucide-react'

import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Checkbox } from '@/components/ui/checkbox'
import { toast } from 'sonner'
import { downloadFile, printFile } from '@/lib/client/file-actions'
import { cn } from '@/lib/utils'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import type { CustomFieldFormValue } from '@/lib/client/custom-fields'
import { siteFileUrl } from '@/lib/client/file-url'
import { UPLOAD_FILE_INPUT_ACCEPT } from '@/lib/shared/upload-policy'

export interface CustomFieldValueInputDefinition {
  id: string
  label: string
  type:
    | 'text'
    | 'number'
    | 'date'
    | 'boolean'
    | 'single_select'
    | 'multi_select'
    | 'phone'
    | 'email'
    | 'file'
  optionsJson?: string[] | null
  required?: boolean
}

interface CustomFieldValueInputProps {
  /** Ko'rinib turgan `<label htmlFor>` bilan bog'lash uchun */
  id?: string
  field: CustomFieldValueInputDefinition
  value: CustomFieldFormValue | undefined
  disabled?: boolean
  placeholder?: string
  onChange: (value: CustomFieldFormValue) => void
  onCommit?: (value: CustomFieldFormValue) => void | Promise<void>
}

const EMPTY_SELECT_VALUE = '__none__'

function getStringValue(value: CustomFieldFormValue | undefined) {
  if (typeof value === 'string') return value
  if (typeof value === 'number') return String(value)
  return ''
}

function getBooleanValue(value: CustomFieldFormValue | undefined) {
  return typeof value === 'boolean' ? value : false
}

function getArrayValue(value: CustomFieldFormValue | undefined) {
  return Array.isArray(value) ? value : []
}

function getFileValue(value: CustomFieldFormValue | undefined) {
  if (value && typeof value === 'object' && !Array.isArray(value) && 'url' in value) {
    return value
  }
  return null
}

export function CustomFieldValueInput({
  id,
  field,
  value,
  disabled,
  placeholder,
  onChange,
  onCommit,
}: CustomFieldValueInputProps) {
  const [uploading, setUploading] = useState(false)
  const stringValue = getStringValue(value)
  const booleanValue = getBooleanValue(value)
  const arrayValue = getArrayValue(value)
  const fileValue = getFileValue(value)

  if (field.type === 'text' || field.type === 'phone' || field.type === 'email') {
    return (
      <Input
        id={id}
        // type="email" emas: eski noto'g'ri qiymat brauzer tekshiruvida butun formani saqlatmay qo'yadi, serverda esa o'zi tekshiriladi
        type="text"
        inputMode={field.type === 'phone' ? 'tel' : field.type === 'email' ? 'email' : undefined}
        aria-label={field.label}
        value={stringValue}
        onChange={(event) => onChange(event.target.value)}
        onBlur={() => void onCommit?.(stringValue)}
        disabled={disabled}
        placeholder={`${field.label} kiriting`}
      />
    )
  }

  if (field.type === 'number') {
    return (
      <Input
        id={id}
        // type="number" emas: brauzer vergulni indamay tashlab, 12,5 ni 125 qiladi. Sonni server o'qiydi
        type="text"
        inputMode="decimal"
        aria-label={field.label}
        value={stringValue}
        onChange={(event) => onChange(event.target.value)}
        onBlur={() => void onCommit?.(stringValue)}
        disabled={disabled}
        placeholder={`${field.label} kiriting`}
      />
    )
  }

  if (field.type === 'date') {
    return (
      <Input
        id={id}
        type="date"
        aria-label={field.label}
        value={stringValue}
        onChange={(event) => {
          const nextValue = event.target.value
          onChange(nextValue)
          void onCommit?.(nextValue)
        }}
        disabled={disabled}
      />
    )
  }

  if (field.type === 'boolean') {
    return (
      <label className="flex items-center gap-2 cursor-pointer">
        <Checkbox
          id={id}
          aria-label={field.label}
          checked={booleanValue}
          onCheckedChange={(checked) => {
            const nextValue = checked === true
            onChange(nextValue)
            void onCommit?.(nextValue)
          }}
          disabled={disabled}
          className="h-4 w-4 rounded border-border"
        />
        <span className="text-sm text-neutral-500 dark:text-neutral-400">{booleanValue ? 'Ha' : "Yo'q"}</span>
      </label>
    )
  }

  if (field.type === 'single_select') {
    return (
      <Select
        value={stringValue}
        onValueChange={(selected) => {
          const nextValue = selected === EMPTY_SELECT_VALUE ? null : selected
          onChange(nextValue)
          void onCommit?.(nextValue)
        }}
        disabled={disabled}
      >
        <SelectTrigger id={id} aria-label={field.label} className="w-full">
          <SelectValue placeholder={placeholder ?? 'Tanlang'} />
        </SelectTrigger>
        <SelectContent className="z-[80]">
          {!field.required && stringValue ? (
            <SelectItem value={EMPTY_SELECT_VALUE}>Tanlanmagan</SelectItem>
          ) : null}
          {(field.optionsJson ?? []).map((option) => (
            <SelectItem key={option} value={option}>
              {option}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    )
  }

  if (field.type === 'multi_select') {
    return (
      <div role="group" aria-label={field.label} className="flex flex-wrap gap-2">
        {(field.optionsJson ?? []).map((option) => {
          const isSelected = arrayValue.includes(option)
          return (
            <button
              key={option}
              type="button"
              aria-pressed={isSelected}
              disabled={disabled}
              onClick={() => {
                const nextValue = isSelected
                  ? arrayValue.filter((item) => item !== option)
                  : [...arrayValue, option]
                onChange(nextValue)
                void onCommit?.(nextValue)
              }}
              className={cn(
                'rounded-full border px-3 py-1 text-xs transition-colors',
                isSelected
                  ? 'border-primary bg-primary text-white'
                  : 'border-border bg-neutral-200 dark:bg-neutral-800 text-neutral-950 dark:text-neutral-50'
              )}
            >
              {option}
            </button>
          )
        })}
      </div>
    )
  }

  if (field.type === 'file') {
    return (
      <div className="space-y-2">
        {fileValue?.url ? (
          <div className="rounded-lg border border-border bg-neutral-200 dark:bg-neutral-800 p-2">
            <div className="flex items-start justify-between gap-2">
              <a
                href={siteFileUrl(fileValue.url)}
                target="_blank"
                rel="noopener noreferrer"
                className="truncate text-sm text-primary hover:underline"
              >
                {fileValue.text || fileValue.url.split('/').pop()}
              </a>
              <button
                type="button"
                aria-label={`${field.label} faylini olib tashlash`}
                disabled={disabled}
                onClick={() => {
                  onChange(null)
                  void onCommit?.(null)
                }}
                className="text-neutral-500 dark:text-neutral-400 hover:text-destructive"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                className="inline-flex items-center gap-1 rounded-md border border-border bg-neutral-50 dark:bg-neutral-950 px-2 py-1 text-xs text-neutral-950 dark:text-neutral-50 transition-colors hover:bg-neutral-200 dark:hover:bg-neutral-800"
                onClick={() => downloadFile(fileValue.url, fileValue.text)}
              >
                <Download className="h-3.5 w-3.5" />
                Yuklab olish
              </button>
              <button
                type="button"
                className="inline-flex items-center gap-1 rounded-md border border-border bg-neutral-50 dark:bg-neutral-950 px-2 py-1 text-xs text-neutral-950 dark:text-neutral-50 transition-colors hover:bg-neutral-200 dark:hover:bg-neutral-800"
                onClick={() => printFile(fileValue.url, fileValue.text)}
              >
                <Printer className="h-3.5 w-3.5" />
                Chop etish
              </button>
            </div>
          </div>
        ) : (
          <div className="relative">
            <input
              id={id ?? `custom-field-file-${field.id}`}
              type="file"
              aria-label={`${field.label}: fayl yuklash`}
              accept={UPLOAD_FILE_INPUT_ACCEPT}
              // `hidden` maydonga klaviatura bilan yetib bo'lmaydi
              className="peer sr-only"
              disabled={disabled || uploading}
              onChange={async (event) => {
                const file = event.target.files?.[0]
                if (!file) return

                const formData = new FormData()
                formData.append('file', file)

                try {
                  setUploading(true)
                  const response = await fetchWithCsrf('/api/upload', {
                    method: 'POST',
                    body: formData,
                  })
                  const body = await response.json().catch(() => ({}))
                  if (!response.ok) {
                    throw new Error(body.error || 'Faylni yuklashda xatolik')
                  }

                  const nextValue = {
                    url: String(body.url),
                    text: typeof body.text === 'string' && body.text.trim() ? body.text.trim() : file.name,
                  }
                  onChange(nextValue)
                  await onCommit?.(nextValue)
                  toast.success('Fayl yuklandi')
                } catch (error) {
                  toast.error(error instanceof Error ? error.message : 'Faylni yuklashda xatolik')
                } finally {
                  setUploading(false)
                  event.target.value = ''
                }
              }}
            />
            <label
              htmlFor={id ?? `custom-field-file-${field.id}`}
              className={cn(
                'peer-focus-visible:ring-2 peer-focus-visible:ring-primary flex h-10 cursor-pointer items-center justify-center rounded-lg border border-dashed border-border text-sm text-neutral-500 dark:text-neutral-400 transition-colors hover:bg-neutral-200/50 dark:hover:bg-neutral-800/50',
                (disabled || uploading) && 'cursor-not-allowed opacity-50'
              )}
            >
              {uploading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Yuklanmoqda...
                </>
              ) : (
                <>
                  <Plus className="mr-2 h-4 w-4" />
                  Fayl yuklash
                </>
              )}
            </label>
          </div>
        )}
      </div>
    )
  }

  return null
}
