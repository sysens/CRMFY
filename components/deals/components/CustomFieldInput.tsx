/**
 * Custom Field Input Component
 * 
 * Maxsus maydon input komponenti (har xil turlar uchun)
 */

'use client'

import { useCallback } from 'react'
import { X, Plus, Loader2 } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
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
        type="number"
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
        type="date"
        value={getStringValue(value)}
        onChange={(e) => {
          onChange(e.target.value)
          onSave?.()
        }}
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
        <input
          type="checkbox"
          checked={boolValue}
          onChange={(e) => {
            onChange(e.target.checked)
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
      <select
        value={getStringValue(value)}
        onChange={(e) => {
          onChange(e.target.value)
          onSave?.()
        }}
        className="w-full h-8 text-sm rounded-md border border-input bg-background px-3"
        disabled={disabled}
        aria-label={field.label}
      >
        <option value="">{PLACEHOLDER_SELECT}</option>
        {field.optionsJson?.map((opt) => (
          <option key={opt} value={opt}>
            {opt}
          </option>
        ))}
      </select>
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
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-muted border-border hover:bg-muted/80'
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
          <div className="flex items-center justify-between p-2 bg-muted rounded border border-border group">
            <a
              href={fileValue.url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-primary hover:underline truncate max-w-[180px] font-medium"
            >
              {getFilenameFromUrl(fileValue.url)}
            </a>
            <button
              type="button"
              onClick={() => {
                onChange(null)
                onSave?.()
              }}
              className="text-muted-foreground hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity"
              disabled={disabled}
              aria-label="Faylni o'chirish"
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        ) : (
          <div className="relative">
            <input
              type="file"
              accept=".pdf,.png,.jpg,.jpeg"
              onChange={handleFileUpload}
              className="hidden"
              id={`file-${field.id}`}
              disabled={disabled || uploading}
            />
            <label
              htmlFor={`file-${field.id}`}
              className={cn(
                'flex items-center justify-center w-full h-8 border border-dashed border-border rounded-md cursor-pointer hover:bg-muted/50 transition-colors text-xs text-muted-foreground font-medium',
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
    <p className="text-sm text-muted-foreground italic">
      {PLACEHOLDER_UNSUPPORTED_FIELD}
    </p>
  )
}
