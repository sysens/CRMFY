/**
 * Custom Fields Section Component
 * 
 * Maxsus maydonlar bo'limi
 */

'use client'

import { useMemo } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { CustomFieldDefinition, EditableCustomFieldValue, CustomFieldType } from '../types'
import { CustomFieldInput } from './CustomFieldInput'
import { 
  LABEL_CUSTOM_FIELDS,
  PLACEHOLDER_NO_CUSTOM_FIELDS
} from '../constants'

interface CustomFieldsSectionProps {
  customFields: CustomFieldDefinition[]
  customFieldValues: Record<string, EditableCustomFieldValue>
  savingFields: Set<string>
  onValueChange: (fieldId: string, value: EditableCustomFieldValue) => void
  onSave: (fieldId: string, fieldType: CustomFieldType, value: EditableCustomFieldValue) => void
}

export function CustomFieldsSection({
  customFields,
  customFieldValues,
  savingFields,
  onValueChange,
  onSave,
}: CustomFieldsSectionProps) {
  // Memoize field rendering for performance
  const renderedFields = useMemo(() => {
    return customFields.map((field) => {
      const currentValue = customFieldValues[field.id]
      const isSaving = savingFields.has(field.id)

      return (
        <div key={field.id} className="rounded-xl border border-neutral-200 bg-neutral-50 p-4 dark:!border-neutral-200 dark:!bg-neutral-50">
          <p className="mb-2 text-[10px] font-bold uppercase text-neutral-500 dark:!text-neutral-500">
            {field.label}
          </p>
          <CustomFieldInput
            field={field}
            value={currentValue}
            disabled={isSaving}
            onChange={(value) => onValueChange(field.id, value)}
            onSave={() => onSave(field.id, field.type as CustomFieldType, currentValue)}
          />
        </div>
      )
    })
  }, [customFields, customFieldValues, savingFields, onValueChange, onSave])

  return (
    <Card className="gap-0 rounded-2xl border-neutral-200 bg-white text-neutral-950 shadow-sm dark:!border-neutral-200 dark:!bg-white dark:!text-neutral-950">
      <CardHeader className="border-b border-neutral-200 dark:!border-neutral-200">
        <CardTitle className="text-base text-neutral-950 dark:!text-neutral-950">{LABEL_CUSTOM_FIELDS}</CardTitle>
        <CardDescription className="text-neutral-500 dark:!text-neutral-500">Bitimga bog&apos;langan qo&apos;shimcha maydonlar.</CardDescription>
      </CardHeader>
      <CardContent className="pt-6">
        {customFields.length === 0 ? (
            <p className="text-sm italic text-neutral-500 dark:!text-neutral-500">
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
