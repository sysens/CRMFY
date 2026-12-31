/**
 * Custom Field Input Component
 * 
 * Maxsus maydon input komponenti (har xil turlar uchun)
 */

'use client'

import { useCallback, useState } from 'react'
import { Download, Loader2, Plus, Printer, X } from 'lucide-react'
import { ConfirmDialog } from '@/components/tasks/components/ConfirmDialog'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { downloadFile, printFile } from '@/lib/client/file-actions'
import { UPLOAD_FILE_INPUT_ACCEPT } from '@/lib/shared/upload-policy'
import type { CustomFieldDefinition, EditableCustomFieldValue } from '../types'
import { useFileUpload } from '../hooks/useFileUpload'
import {
  getStringValue,
  getBooleanValue,
  getArrayValue,
  getFileValue,
} from '../utils/customFieldHelpers'
import { siteFileUrl } from '@/lib/client/file-url'
import { getFilenameFromUrl } from '../utils/formatters'
import { 
  LABEL_YES, 
  LABEL_NO, 
  PLACEHOLDER_SELECT,
  PLACEHOLDER_UPLOAD_FILE,
  PLACEHOLDER_UNSUPPORTED_FIELD
} from '../constants'

interface CustomFieldInputProps {
  /** Ko'rinib turgan `<label htmlFor>` bilan bog'lash uchun */
  id?: string
  field: CustomFieldDefinition
  value: EditableCustomFieldValue
  disabled: boolean
  onChange: (value: EditableCustomFieldValue) => void
  onSave?: () => void
  /** Fayl yuklanishi boshlanganda `true`, tugaganda `false` */
  onUploadingChange?: (uploading: boolean) => void
}

const EMPTY_SELECT_VALUE = '__none__'

export function CustomFieldInput({
  id,
  field,
  value,
  disabled,
  onChange,
  onSave,
  onUploadingChange,
}: CustomFieldInputProps) {
  const { uploading, uploadFile } = useFileUpload()
  const [confirmingRemoval, setConfirmingRemoval] = useState(false)

  const handleSave = useCallback(() => {
    onSave?.()
  }, [onSave])

  const handleFileUpload = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0]
      if (!file) return

      onUploadingChange?.(true)
      const result = await uploadFile(file)
      if (result) {
        onChange({ url: result.url, text: result.text })
        onSave?.()
      }
      onUploadingChange?.(false)

      // Reset input
      e.target.value = ''
    },
    [uploadFile, onChange, onSave, onUploadingChange]
  )

  // Text-based fields
  if (field.type === 'text' || field.type === 'phone' || field.type === 'email') {
    return (
      <Input
        id={id}
        // type="email" emas: brauzer kiritilgan matnni o'zi rad etmasin, format serverda o'zbekcha xabar bilan tekshiriladi
        type="text"
        inputMode={field.type === 'phone' ? 'tel' : field.type === 'email' ? 'email' : undefined}
        value={getStringValue(value)}
        onChange={(e) => onChange(e.target.value)}
        onBlur={handleSave}
        placeholder={`${field.label} kiriting`}
        className="h-8 text-sm"
        aria-label={field.label}
        disabled={disabled}
      />
    )
  }

  // Number field
  if (field.type === 'number') {
    return (
      <Input
        id={id}
        // type="number" emas: brauzer vergulni indamay tashlab, 12,5 ni 125 qiladi. Sonni server o'qiydi
        type="text"
        inputMode="decimal"
        value={getStringValue(value)}
        onChange={(e) => onChange(e.target.value)}
        onBlur={handleSave}
        placeholder={`${field.label} kiriting`}
        className="h-8 text-sm"
        disabled={disabled}
        aria-label={field.label}
      />
    )
  }

  // Date field
  if (field.type === 'date') {
    return (
      <Input
        id={id}
        type="date"
        value={getStringValue(value)}
        onChange={(e) => onChange(e.target.value)}
        onBlur={handleSave}
        className="h-8 text-sm"
        disabled={disabled}
        aria-label={field.label}
      />
    )
  }

  // Boolean field
  if (field.type === 'boolean') {
    const boolValue = getBooleanValue(value)
    return (
      <label className="flex items-center gap-2 cursor-pointer">
        <Checkbox
          id={id}
          checked={boolValue}
          onCheckedChange={(checked) => {
            onChange(checked === true)
            onSave?.()
          }}
          className="w-4 h-4 rounded border-border"
          disabled={disabled}
          aria-label={field.label}
        />
        <span className="text-sm">{boolValue ? LABEL_YES : LABEL_NO}</span>
      </label>
    )
  }

  // Single select field
  if (field.type === 'single_select') {
    return (
      <Select
        value={getStringValue(value)}
        onValueChange={(nextValue) => {
          onChange(nextValue === EMPTY_SELECT_VALUE ? null : nextValue)
          onSave?.()
        }}
        disabled={disabled}
      >
        <SelectTrigger id={id} className="h-8 w-full text-sm" aria-label={field.label}>
          <SelectValue placeholder={PLACEHOLDER_SELECT} />
        </SelectTrigger>
        <SelectContent>
        {!field.required && getStringValue(value) ? (
          <SelectItem value={EMPTY_SELECT_VALUE}>Tanlanmagan</SelectItem>
        ) : null}
        {field.optionsJson?.map((opt) => (
          <SelectItem key={opt} value={opt}>
            {opt}
          </SelectItem>
        ))}
        </SelectContent>
      </Select>
    )
  }

  // Multi select field
  if (field.type === 'multi_select') {
    const arrayValue = getArrayValue(value)
    return (
      <div id={id} role="group" aria-label={field.label} className="flex flex-wrap gap-1">
        {field.optionsJson?.map((opt, idx) => {
          const isSelected = arrayValue.includes(opt)
          return (
            <button
              key={`${field.id}-${idx}`}
              type="button"
              onClick={() => {
                const newValue = isSelected
                  ? arrayValue.filter((v) => v !== opt)
                  : [...arrayValue, opt]
                onChange(newValue)
                onSave?.()
              }}
              className={cn(
                'px-2 py-1 text-xs rounded-full border transition-colors',
                isSelected
                  ? 'bg-primary text-white border-primary'
                  : 'bg-neutral-200 dark:bg-neutral-800 border-border hover:bg-neutral-200/80 dark:hover:bg-neutral-800/80'
              )}
              disabled={disabled}
              aria-label={`${opt} ${isSelected ? 'tanlangan' : 'tanlanmagan'}`}
            >
              {opt}
            </button>
          )
        })}
      </div>
    )
  }

  // File field
  if (field.type === 'file') {
    const fileValue = getFileValue(value)
    return (
      <div className="space-y-2">
        {fileValue?.url ? (
          <div className="rounded border border-border bg-neutral-200 dark:bg-neutral-800 p-2">
            <div className="flex items-center justify-between gap-2">
              <a
                href={siteFileUrl(fileValue.url)}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-primary hover:underline truncate max-w-45 font-medium"
              >
                {fileValue.text || getFilenameFromUrl(fileValue.url)}
              </a>
              <button
                type="button"
                onClick={() => setConfirmingRemoval(true)}
                className="text-neutral-500 dark:text-neutral-400 hover:text-red-500"
                disabled={disabled}
                aria-label="Faylni o'chirish"
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
            <ConfirmDialog
              open={confirmingRemoval}
              onOpenChange={setConfirmingRemoval}
              title="Faylni o'chirish"
              description={`"${fileValue.text || getFilenameFromUrl(fileValue.url)}" faylini "${field.label}" maydonidan o'chirasizmi?`}
              confirmText="O'chirish"
              variant="destructive"
              onConfirm={() => {
                onChange(null)
                onSave?.()
              }}
            />
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => downloadFile(fileValue.url, fileValue.text)}
                className="inline-flex items-center gap-1 rounded-md border border-border bg-neutral-50 dark:bg-neutral-950 px-2 py-1 text-[11px] text-neutral-950 dark:text-neutral-50 transition-colors hover:bg-neutral-200 dark:hover:bg-neutral-800"
              >
                <Download size={12} aria-hidden="true" />
                Yuklab olish
              </button>
              <button
                type="button"
                onClick={() => printFile(fileValue.url, fileValue.text)}
                className="inline-flex items-center gap-1 rounded-md border border-border bg-neutral-50 dark:bg-neutral-950 px-2 py-1 text-[11px] text-neutral-950 dark:text-neutral-50 transition-colors hover:bg-neutral-200 dark:hover:bg-neutral-800"
              >
                <Printer size={12} aria-hidden="true" />
                Chop etish
              </button>
            </div>
          </div>
        ) : (
          <div className="relative">
            <input
              type="file"
              accept={UPLOAD_FILE_INPUT_ACCEPT}
              onChange={handleFileUpload}
              // `hidden` maydonga klaviatura bilan yetib bo'lmaydi
              className="peer sr-only"
              aria-label={`${field.label}: fayl yuklash`}
              id={id ?? `file-${field.id}`}
              disabled={disabled || uploading}
            />
            <label
              htmlFor={id ?? `file-${field.id}`}
              className={cn(
                'peer-focus-visible:ring-2 peer-focus-visible:ring-primary flex items-center justify-center w-full h-8 border border-dashed border-border rounded-md cursor-pointer hover:bg-neutral-200/50 dark:hover:bg-neutral-800/50 transition-colors text-xs text-neutral-500 dark:text-neutral-400 font-medium',
                (disabled || uploading) && 'opacity-50 cursor-not-allowed'
              )}
            >
              {uploading ? (
                <>
                  <Loader2 size={14} className="animate-spin mr-1" aria-hidden="true" />
                  Yuklanmoqda...
                </>
              ) : (
                <>
                  <Plus size={14} className="mr-1" aria-hidden="true" />
                  {PLACEHOLDER_UPLOAD_FILE}
                </>
              )}
            </label>
          </div>
        )}
      </div>
    )
  }

  // Unsupported field type
  return (
    <p className="text-sm text-neutral-500 dark:text-neutral-400 italic">
      {PLACEHOLDER_UNSUPPORTED_FIELD}
    </p>
  )
}
