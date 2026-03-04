/**
 * Custom Fields Hook
 * 
 * Maxsus maydonlar bilan ishlash uchun custom hook
 */

import { useState, useCallback, useRef, useEffect } from 'react'
import * as Sentry from '@sentry/nextjs'
import { toast } from 'sonner'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import type { 
  Deal, 
  EditableCustomFieldValue,
  CustomFieldType
} from '../types'
import { 
  parseCustomFieldValues,
  createCustomFieldPayload 
} from '../utils/customFieldHelpers'
import {
  API_CUSTOM_FIELDS,
  FETCH_TIMEOUT_MS,
  DEBOUNCE_DELAY_MS,
  ERROR_SAVE_CUSTOM_FIELD,
} from '../constants'

interface UseCustomFieldsProps {
  deal: Deal | null
  onRefetch: () => Promise<void>
}

interface UseCustomFieldsReturn {
  customFieldValues: Record<string, EditableCustomFieldValue>
  setCustomFieldValues: React.Dispatch<React.SetStateAction<Record<string, EditableCustomFieldValue>>>
  savingFields: Set<string>
  saveCustomFieldValue: (fieldId: string, fieldType: CustomFieldType, value: EditableCustomFieldValue) => Promise<void>
}

export function useCustomFields({
  deal,
  onRefetch,
}: UseCustomFieldsProps): UseCustomFieldsReturn {
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, EditableCustomFieldValue>>({})
  const [savingFields, setSavingFields] = useState<Set<string>>(new Set())
  
  const abortControllersRef = useRef<Map<string, AbortController>>(new Map())
  const saveQueueRef = useRef<Map<string, NodeJS.Timeout>>(new Map())

  // Parse custom field values when deal changes
  useEffect(() => {
    if (deal?.customFields) {
      setCustomFieldValues(parseCustomFieldValues(deal.customFields))
    }
  }, [deal])

  const saveCustomFieldValue = useCallback(
    async (fieldId: string, fieldType: CustomFieldType, value: EditableCustomFieldValue) => {
      if (!deal) return

      // Clear existing timeout for this field
      const existingTimeout = saveQueueRef.current.get(fieldId)
      if (existingTimeout) {
        clearTimeout(existingTimeout)
      }

      // Debounce save for text fields
      if (fieldType === 'text' || fieldType === 'phone' || fieldType === 'email' || fieldType === 'number') {
        const timeout = setTimeout(() => {
          performSave(fieldId, fieldType, value)
        }, DEBOUNCE_DELAY_MS)
        
        saveQueueRef.current.set(fieldId, timeout)
      } else {
        // Immediate save for other field types
        await performSave(fieldId, fieldType, value)
      }
    },
    [deal]
  )

  const performSave = useCallback(async (
    fieldId: string,
    fieldType: CustomFieldType,
    value: EditableCustomFieldValue
  ) => {
    if (!deal) return

    // Add to saving set
    setSavingFields(prev => new Set(prev).add(fieldId))

    // Cancel previous request for this field
    const existingController = abortControllersRef.current.get(fieldId)
    if (existingController) {
      existingController.abort()
    }

    const controller = new AbortController()
    abortControllersRef.current.set(fieldId, controller)

    const timeoutId = setTimeout(() => {
      controller.abort()
    }, FETCH_TIMEOUT_MS)

    try {
      const payload = createCustomFieldPayload(fieldId, fieldType, value, deal.id)

      const res = await fetchWithCsrf(API_CUSTOM_FIELDS, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      })

      clearTimeout(timeoutId)

      if (!res.ok) {
        throw new Error(`HTTP error! status: ${res.status}`)
      }

      // Silently refetch deal data
      await onRefetch()
    } catch (err) {
      clearTimeout(timeoutId)

      if (err instanceof Error && err.name !== 'AbortError') {
        toast.error(ERROR_SAVE_CUSTOM_FIELD)
        Sentry.captureException(err, {
          tags: { component: 'DealDetailModal', action: 'save-custom-field' },
          extra: { dealId: deal.id, fieldId, fieldType, value },
        })
      }
    } finally {
      // Remove from saving set
      setSavingFields(prev => {
        const newSet = new Set(prev)
        newSet.delete(fieldId)
        return newSet
      })
      
      // Cleanup
      abortControllersRef.current.delete(fieldId)
      saveQueueRef.current.delete(fieldId)
    }
  }, [deal, onRefetch])

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      // Cancel all pending requests
      abortControllersRef.current.forEach(controller => controller.abort())
      abortControllersRef.current.clear()
      
      // Clear all timeouts
      saveQueueRef.current.forEach(timeout => clearTimeout(timeout))
      saveQueueRef.current.clear()
    }
  }, [])

  return {
    customFieldValues,
    setCustomFieldValues,
    savingFields,
    saveCustomFieldValue,
  }
}
