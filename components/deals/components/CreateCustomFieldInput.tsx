'use client'

import React from 'react'
import { X, Loader2, Plus } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { siteFileUrl } from '@/lib/client/file-url'
import { UPLOAD_FILE_INPUT_ACCEPT } from '@/lib/shared/upload-policy'
import {
  LABEL_UPLOADING,
  LABEL_UPLOAD,
  LABEL_YES,
  LABEL_NO,
  PLACEHOLDER_SELECT,
  PLACEHOLDER_ENTER,
} from '../constants'
import type { EditableCustomFieldValue } from '../types'

interface CustomFieldDefinition {
  id: string
  label: string
  type: string
  optionsJson?: string[]
}

interface CreateCustomFieldInputProps {
  field: CustomFieldDefinition
  value: EditableCustomFieldValue
  onChange: (fieldId: string, value: EditableCustomFieldValue) => void
  onFileUpload: (e: React.ChangeEvent<HTMLInputElement>, fieldId: string) => void
  uploadingFieldId: string | null
}

export function CreateCustomFieldInput({
  field,
  value,
  onChange,
  onFileUpload,
  uploadingFieldId,
}: CreateCustomFieldInputProps) {
  const stringValue = typeof value === 'string' ? value : typeof value === 'number' ? String(value) : ''
  const boolValue = typeof value === 'boolean' ? value : false
  const fileValue = typeof value === 'object' && value !== null && 'url' in value ? value : null
  const isUploading = uploadingFieldId === field.id

  const renderInput = () => {
    switch (field.type) {
      case 'text':
      case 'phone':
      case 'email':
        return (
          <Input
            type={field.type === 'email' ? 'email' : 'text'}
            value={stringValue}
            onChange={(e) => onChange(field.id, e.target.value)}
            placeholder={`${field.label} ${PLACEHOLDER_ENTER}`}
            className="h-9"
          />
        )

      case 'number':
        return (
          <Input
            type="number"
            value={stringValue}
            onChange={(e) => onChange(field.id, e.target.value)}
            placeholder={`${field.label} ${PLACEHOLDER_ENTER}`}
            className="h-9"
          />
        )

      case 'date':
        return (
          <Input
            type="date"
            value={stringValue}
            onChange={(e) => onChange(field.id, e.target.value)}
            className="h-9"
          />
        )

      case 'boolean':
        return (
          <label className="flex items-center gap-2 cursor-pointer h-9">
            <Checkbox
              checked={boolValue}
              onCheckedChange={(checked) => onChange(field.id, checked === true)}
              className="w-4 h-4 rounded border-border"
            />
            <span className="text-sm">{boolValue ? LABEL_YES : LABEL_NO}</span>
          </label>
        )

      case 'single_select':
        return (
          <Select
            value={stringValue}
            onValueChange={(v) => onChange(field.id, v)}
          >
            <SelectTrigger className="h-9">
              <SelectValue placeholder={PLACEHOLDER_SELECT} />
            </SelectTrigger>
            <SelectContent>
              {[...new Set((field.optionsJson || []) as string[])].map((opt, idx) => (
                <SelectItem key={`${field.id}-s-${idx}`} value={opt}>
                  {opt}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )

      case 'file':
        return (
          <div className="space-y-2">
            {fileValue?.url ? (
              <div className="flex items-center justify-between p-2 bg-neutral-200 dark:bg-neutral-800 rounded border border-border group">
                <a
                  href={siteFileUrl(fileValue.url)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-primary hover:underline truncate min-w-37.5 font-medium"
                >
                  {fileValue.url.split('/').pop()}
                </a>
                <button
                  type="button"
                  onClick={() => onChange(field.id, null)}
                  className="text-neutral-500 dark:text-neutral-400 hover:text-red-500 transition-colors"
                >
                  <X size={14} />
                </button>
              </div>
            ) : (
              <div className="relative">
                <input
                  type="file"
                  accept={UPLOAD_FILE_INPUT_ACCEPT}
                  onChange={(e) => onFileUpload(e, field.id)}
                  className="hidden"
                  id={`file-deal-${field.id}`}
                  disabled={isUploading}
                />
                <label
                  htmlFor={`file-deal-${field.id}`}
                  className={cn(
                    "flex items-center justify-center w-full h-9 border border-dashed border-border rounded-md cursor-pointer hover:bg-neutral-200/50 dark:hover:bg-neutral-800/50 transition-colors text-xs text-neutral-500 dark:text-neutral-400 font-medium",
                    isUploading && "opacity-50 cursor-not-allowed"
                  )}
                >
                  {isUploading ? (
                    <Loader2 size={14} className="animate-spin mr-1" />
                  ) : (
                    <Plus size={14} className="mr-1" />
                  )}
                  {isUploading ? LABEL_UPLOADING : LABEL_UPLOAD}
                </label>
              </div>
            )}
          </div>
        )

      default:
        return null
    }
  }

  return (
    <div className="space-y-1">
      <label className="text-xs text-neutral-500 dark:text-neutral-400">{field.label}</label>
      {renderInput()}
    </div>
  )
}
