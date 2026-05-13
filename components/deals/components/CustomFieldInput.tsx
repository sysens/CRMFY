/**
 * Custom Field Input Component
 * 
 * Maxsus maydon input komponenti (har xil turlar uchun)
 */

'use client'

import { useCallback } from 'react'
import { Download, Loader2, Plus, Printer, X } from 'lucide-react'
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
import { getFilenameFromUrl } from '../utils/formatters'
import { 
  LABEL_YES, 
  LABEL_NO, 
  PLACEHOLDER_SELECT,
  PLACEHOLDER_UPLOAD_FILE,
  PLACEHOLDER_UNSUPPORTED_FIELD
} from '../constants'

interface CustomFieldInputProps {
  field: CustomFieldDefinition
  value: EditableCustomFieldValue
  disabled: boolean
  onChange: (value: EditableCustomFieldValue) => void
  onSave?: () => void
}

export function CustomFieldInput({
  field,
  value,
  disabled,
  onChange,
  onSave,
}: CustomFieldInputProps) {
  const { uploading, uploadFile } = useFileUpload()

  const handleSave = useCallback(() => {
    onSave?.()
  }, [onSave])

  const handleFileUpload = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0]
      if (!file) return

      const result = await uploadFile(file)
      if (result) {
        onChange({ url: result.url, text: result.text })
        onSave?.()
      }

      // Reset input
      e.target.value = ''
    },
    [uploadFile, onChange, onSave]
  )

  // Text-based fields
  if (field.type === 'text' || field.type === 'phone' || field.type === 'email') {
    return (
      <Input
        type={field.type === 'email' ? 'email' : 'text'}
        value={getStringValue(value)}
        onChange={(e) => onChange(e.target.value)}
        onBlur={handleSave}
        placeholder={`${field.label} kiriting`}
        className="h-8 rounded-md border-neutral-700 bg-neutral-900 text-sm text-neutral-100"
        aria-label={field.label}
        disabled={disabled}
      />
    )
  }

  // Number field
  if (field.type === 'number') {
    return (
      <Input
        type="number"
        value={getStringValue(value)}
        onChange={(e) => onChange(e.target.value)}
        onBlur={handleSave}
        placeholder={`${field.label} kiriting`}
        className="h-8 rounded-md border-neutral-700 bg-neutral-900 text-sm text-neutral-100"
        disabled={disabled}
        aria-label={field.label}
      />
    )
  }

  // Date field
  if (field.type === 'date') {
    return (
      <Input
        type="date"
        value={getStringValue(value)}
        onChange={(e) => {
          onChange(e.target.value)
          onSave?.()
        }}
        className="h-8 rounded-md border-neutral-700 bg-neutral-900 text-sm text-neutral-100"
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
          checked={boolValue}
          onCheckedChange={(checked) => {
            onChange(checked === true)
            onSave?.()
          }}
          className="w-4 h-4 rounded border-border"
          disabled={disabled}
          aria-label={field.label}
        />
        <span className="text-sm text-neutral-200">{boolValue ? LABEL_YES : LABEL_NO}</span>
      </label>
    )
  }

  // Single select field
  if (field.type === 'single_select') {
    return (
      <Select
        value={getStringValue(value)}
        onValueChange={(nextValue) => {
          onChange(nextValue)
          onSave?.()
        }}
        disabled={disabled}
      >
        <SelectTrigger className="h-8 w-full rounded-md border-neutral-700 bg-neutral-900 text-sm text-neutral-100" aria-label={field.label}>
          <SelectValue placeholder={PLACEHOLDER_SELECT} />
        </SelectTrigger>
        <SelectContent>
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
      <div className="flex flex-wrap gap-1">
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
                  ? 'border-neutral-300 bg-neutral-100 text-neutral-950'
                  : 'border-neutral-700 bg-neutral-900 text-neutral-300 hover:bg-neutral-800'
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
          <div className="rounded border border-neutral-800 bg-neutral-900 p-2 group">
            <div className="flex items-center justify-between gap-2">
              <a
                href={fileValue.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-neutral-200 hover:underline truncate max-w-45 font-medium"
              >
                {getFilenameFromUrl(fileValue.url)}
              </a>
              <button
                type="button"
                onClick={() => {
                  onChange(null)
                  onSave?.()
                }}
                className="text-neutral-500 hover:text-red-400 opacity-0 group-hover:opacity-100 transition-opacity"
                disabled={disabled}
                aria-label="Faylni o'chirish"
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => downloadFile(fileValue.url, fileValue.text)}
                className="inline-flex items-center gap-1 rounded-md border border-neutral-700 bg-neutral-950 px-2 py-1 text-[11px] text-neutral-100 transition-colors hover:bg-neutral-800"
              >
                <Download size={12} aria-hidden="true" />
                Yuklab olish
              </button>
              <button
                type="button"
                onClick={() => printFile(fileValue.url, fileValue.text)}
                className="inline-flex items-center gap-1 rounded-md border border-neutral-700 bg-neutral-950 px-2 py-1 text-[11px] text-neutral-100 transition-colors hover:bg-neutral-800"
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
              className="hidden"
              id={`file-${field.id}`}
              disabled={disabled || uploading}
            />
            <label
              htmlFor={`file-${field.id}`}
              className={cn(
                'flex items-center justify-center w-full h-8 border border-dashed border-neutral-700 rounded-md cursor-pointer hover:bg-neutral-800 transition-colors text-xs text-neutral-500 font-medium',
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
    <p className="text-sm text-neutral-500 italic">
      {PLACEHOLDER_UNSUPPORTED_FIELD}
    </p>
  )
}
