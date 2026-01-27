/**
 * Custom Field Helpers
 * 
 * Custom field bilan ishlash uchun utility functions
 */

import type { 
  CustomFieldValue, 
  EditableCustomFieldValue,
  CustomFieldSavePayload,
  CustomFieldType
} from '../types'
import { ENTITY_TYPE_DEAL } from '../constants'

/**
 * Parse custom field values from API response
 * @param customFields - Custom fields from API
 * @returns Parsed custom field values
 */
export function parseCustomFieldValues(
  customFields: CustomFieldValue[]
): Record<string, EditableCustomFieldValue> {
  const values: Record<string, EditableCustomFieldValue> = {}
  
  customFields?.forEach((cf) => {
    if (cf.valueString !== null) {
      values[cf.fieldId] = cf.valueString
    } else if (cf.valueNumber !== null) {
      values[cf.fieldId] = Number(cf.valueNumber)
    } else if (cf.valueBool !== null) {
      values[cf.fieldId] = cf.valueBool
    } else if (cf.valueDate !== null) {
      const dateStr = cf.valueDate instanceof Date ? cf.valueDate.toISOString() : String(cf.valueDate)
      values[cf.fieldId] = dateStr.split('T')[0]
    } else if (cf.valueJson !== null) {
      values[cf.fieldId] = cf.valueJson
    }
  })
  
  return values
}

/**
 * Get string value from custom field value
 * @param value - Custom field value
 * @returns String representation
 */
export function getStringValue(value: EditableCustomFieldValue): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number') return String(value)
  return ''
}

/**
 * Get boolean value from custom field value
 * @param value - Custom field value
 * @returns Boolean value
 */
export function getBooleanValue(value: EditableCustomFieldValue): boolean {
  return typeof value === 'boolean' ? value : false
}

/**
 * Get array value from custom field value
 * @param value - Custom field value
 * @returns Array value
 */
export function getArrayValue(value: EditableCustomFieldValue): string[] {
  return Array.isArray(value) ? value : []
}

/**
 * Get file value from custom field value
 * @param value - Custom field value
 * @returns File value or null
 */
export function getFileValue(
  value: EditableCustomFieldValue
): { url: string; text?: string } | null {
  if (
    typeof value === 'object' && 
    value !== null && 
    !Array.isArray(value) && 
    'url' in value
  ) {
    return value
  }
  return null
}

/**
 * Create custom field save payload
 * @param fieldId - Field ID
 * @param fieldType - Field type
 * @param value - Field value
 * @param entityId - Entity ID
 * @returns Save payload
 */
export function createCustomFieldPayload(
  fieldId: string,
  fieldType: CustomFieldType,
  value: EditableCustomFieldValue,
  entityId: string
): CustomFieldSavePayload {
  const payload: CustomFieldSavePayload = {
    fieldId,
    entityType: ENTITY_TYPE_DEAL,
    entityId,
  }

  switch (fieldType) {
    case 'text':
    case 'phone':
    case 'email':
    case 'single_select':
      payload.valueString = (value as string) || null
      break
      
    case 'number':
      payload.valueNumber = value !== '' ? parseFloat(String(value)) : null
      break
      
    case 'boolean':
      payload.valueBool = value as boolean
      break
      
    case 'date':
      payload.valueDate = (value as string) || null
      break
      
    case 'multi_select':
      payload.valueJson = value as string[]
      break
      
    case 'file':
      payload.valueJson = value as { url: string; text?: string } | null
      if (value && typeof value === 'object' && 'text' in value && value.text) {
        payload.valueString = value.text
      }
      break
  }

  return payload
}

/**
 * Check if field type is text-based
 * @param type - Field type
 * @returns True if text-based
 */
export function isTextBasedField(type: CustomFieldType): boolean {
  return type === 'text' || type === 'phone' || type === 'email'
}

/**
 * Check if field type is select-based
 * @param type - Field type
 * @returns True if select-based
 */
export function isSelectField(type: CustomFieldType): boolean {
  return type === 'single_select' || type === 'multi_select'
}
