/**
 * Custom Fields Section Component
 * 
 * Maxsus maydonlar bo'limi
 */

'use client'

import { useMemo } from 'react'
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
        <div key={field.id} className="p-3 bg-muted/30 rounded-lg border border-border">
          <p className="text-[10px] text-muted-foreground uppercase font-bold mb-2">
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
    <div className="space-y-4 pt-4 border-t border-border">
      <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-widest">
        {LABEL_CUSTOM_FIELDS}
      </h3>
      {customFields.length === 0 ? (
        <p className="text-sm text-muted-foreground italic">
          {PLACEHOLDER_NO_CUSTOM_FIELDS}
        </p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {renderedFields}
        </div>
      )}
    </div>
  )
}
