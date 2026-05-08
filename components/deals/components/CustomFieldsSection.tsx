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
        <div key={field.id} className="rounded-xl border border-border/60 bg-neutral-200/20 dark:bg-neutral-800/20 p-4">
          <p className="mb-2 text-[10px] font-bold uppercase text-neutral-500 dark:text-neutral-400">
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
    <Card className="gap-0 rounded-2xl border-border/70 shadow-sm">
      <CardHeader className="border-b border-border/60">
        <CardTitle className="text-base">{LABEL_CUSTOM_FIELDS}</CardTitle>
        <CardDescription>Bitimga bog&apos;langan qo&apos;shimcha maydonlar.</CardDescription>
      </CardHeader>
      <CardContent className="pt-6">
        {customFields.length === 0 ? (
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
