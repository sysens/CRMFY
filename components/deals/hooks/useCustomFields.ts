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

  const saveCustomFieldValue = useCallback(
    async (fieldId: string, fieldType: CustomFieldType, value: EditableCustomFieldValue) => {
      if (!deal) return

      const existingTimeout = saveQueueRef.current.get(fieldId)
      if (existingTimeout) {
        clearTimeout(existingTimeout)
      }

      if (fieldType === 'text' || fieldType === 'phone' || fieldType === 'email' || fieldType === 'number') {
        const timeout = setTimeout(() => {
          void performSave(fieldId, fieldType, value)
        }, DEBOUNCE_DELAY_MS)

        saveQueueRef.current.set(fieldId, timeout)
      } else {
        await performSave(fieldId, fieldType, value)
      }
    },
    [deal, performSave]
  )

  // Cleanup on unmount
  useEffect(() => {
    const abortControllers = abortControllersRef.current
    const saveQueue = saveQueueRef.current

    return () => {
      abortControllers.forEach(controller => controller.abort())
      abortControllers.clear()

      saveQueue.forEach(timeout => clearTimeout(timeout))
      saveQueue.clear()
    }
  }, [])

  return {
    customFieldValues,
    setCustomFieldValues,
    savingFields,
    saveCustomFieldValue,
  }
}
