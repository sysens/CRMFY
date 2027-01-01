/**
 * Custom Fields Section Component
 * 
 * Maxsus maydonlar bo'limi
 */

'use client'

import { useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { CustomFieldDefinition, EditableCustomFieldValue, CustomFieldType } from '../types'
import { CustomFieldInput } from './CustomFieldInput'
import {
  ERROR_FETCH_CUSTOM_FIELDS,
  LABEL_CUSTOM_FIELDS,
  PLACEHOLDER_NO_CUSTOM_FIELDS
} from '../constants'

interface CustomFieldsSectionProps {
  customFields: CustomFieldDefinition[]
  customFieldValues: Record<string, EditableCustomFieldValue>
  savingFields: Set<string>
  /** Foydalanuvchi bu bitimni tahrirlay olmaydi */
  readOnly?: boolean
  loadFailed?: boolean
  onRetry?: () => void
  onValueChange: (fieldId: string, fieldType: CustomFieldType, value: EditableCustomFieldValue) => void
  onSave: (fieldId: string) => void
}

export function CustomFieldsSection({
  customFields,
  customFieldValues,
  savingFields,
  readOnly = false,
  loadFailed = false,
  onRetry,
  onValueChange,
  onSave,
}: CustomFieldsSectionProps) {
  // Memoize field rendering for performance
  const renderedFields = useMemo(() => {
    return customFields.map((field) => {
      const currentValue = customFieldValues[field.id]
      const isSaving = savingFields.has(field.id)

      return (
        <div key={field.id} className="rounded-md border border-border bg-neutral-50 dark:bg-neutral-950 p-4">
          <label htmlFor={`custom-field-${field.id}`} className="mb-2 block text-sm font-medium">
            {field.label}
          </label>
          <CustomFieldInput
            id={`custom-field-${field.id}`}
            field={field}
            value={currentValue}
            disabled={readOnly || isSaving}
            onChange={(value) => onValueChange(field.id, field.type, value)}
            onSave={() => onSave(field.id)}
          />
        </div>
      )
    })
  }, [customFields, customFieldValues, savingFields, readOnly, onValueChange, onSave])

  return (
    <Card className="gap-0 rounded-md border-border bg-neutral-50 dark:bg-neutral-900 text-neutral-950 dark:text-neutral-50 shadow-sm">
      <CardHeader className="border-b border-border px-4 py-3">
        <CardTitle className="text-base font-medium">{LABEL_CUSTOM_FIELDS}</CardTitle>
        <CardDescription className="text-[11px] text-neutral-500 dark:text-neutral-400">Bitimga bog&apos;langan qo&apos;shimcha maydonlar.</CardDescription>
      </CardHeader>
      <CardContent className="p-4">
        {customFields.length === 0 && loadFailed ? (
          <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-neutral-500 dark:text-neutral-400">
            {ERROR_FETCH_CUSTOM_FIELDS}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onRetry}
            >
              Qayta urinish
            </Button>
          </div>
        ) : customFields.length === 0 ? (
          <p className="text-sm italic text-neutral-500 dark:text-neutral-400">
            {PLACEHOLDER_NO_CUSTOM_FIELDS}
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {renderedFields}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
