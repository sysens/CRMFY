/**
 * Custom Field Helpers
 * 
 * Custom field bilan ishlash uchun utility functions
 */

import type { 
  EditableCustomFieldValue,
  CustomFieldSavePayload,
  CustomFieldType
} from '../types'
import { ENTITY_TYPE_DEAL } from '../constants'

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
    // Son ham matn holicha ketadi: parseFloat "5000-6000" ni 5000 deb o'qirdi, server esa xato bilan rad etadi
    case 'number':
      payload.valueString = (value as string) || null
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
