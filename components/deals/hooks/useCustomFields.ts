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
import { parseCustomFieldFormValues } from '@/lib/client/custom-fields'
import { createCustomFieldPayload } from '../utils/customFieldHelpers'
import {
  API_CUSTOM_FIELDS,
  DEAL_ERROR_TEXT,
  FETCH_TIMEOUT_MS,
  ERROR_SAVE_CUSTOM_FIELD,
  ERROR_TIMEOUT,
} from '../constants'

/** Foydalanuvchi o'zgartirgan, lekin server hali tasdiqlamagan qiymat */
interface FieldEdit {
  fieldType: CustomFieldType
  value: EditableCustomFieldValue
}

interface UseCustomFieldsProps {
  deal: Deal | null
  onRefetch: () => Promise<void>
}

interface UseCustomFieldsReturn {
  customFieldValues: Record<string, EditableCustomFieldValue>
  savingFields: Set<string>
  changeCustomFieldValue: (fieldId: string, fieldType: CustomFieldType, value: EditableCustomFieldValue, isInvalid?: boolean) => void
  /** Maydonning oxirgi o'zgarishini saqlaydi; o'zgarish bo'lmasa hech narsa yubormaydi */
  saveCustomFieldValue: (fieldId: string) => void
}

export function useCustomFields({
  deal,
  onRefetch,
}: UseCustomFieldsProps): UseCustomFieldsReturn {
  const dealId = deal?.id
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, EditableCustomFieldValue>>({})
  const [savingFields, setSavingFields] = useState<Set<string>>(new Set())
  const [prevDeal, setPrevDeal] = useState<Deal | null>(null)
  // editsRef'dagi qiymatlarning nusxasi: renderda ref o'qilmaydi
  const [unsavedValues, setUnsavedValues] = useState<Record<string, EditableCustomFieldValue>>({})

  // Ref: "o'zgardi" va "saqla" bitta hodisada ketma-ket chaqiriladi, state esa hali eski bo'ladi
  const editsRef = useRef<Map<string, FieldEdit>>(new Map())
  const inFlightRef = useRef<Set<FieldEdit>>(new Set())
  const dealRef = useRef(deal)

  const performSave = useCallback(async (targetDealId: string, fieldId: string) => {
    const edit = editsRef.current.get(fieldId)
    if (!edit || inFlightRef.current.has(edit)) return

    const discardEdit = () => {
      if (editsRef.current.get(fieldId) !== edit) return
      editsRef.current.delete(fieldId)
      setUnsavedValues(prev => Object.fromEntries(Object.entries(prev).filter(([id]) => id !== fieldId)))
    }

    inFlightRef.current.add(edit)
    setSavingFields(prev => new Set(prev).add(fieldId))

    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)

    try {
      const res = await fetchWithCsrf(API_CUSTOM_FIELDS, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(createCustomFieldPayload(fieldId, edit.fieldType, edit.value, targetDealId)),
        signal: controller.signal,
      })

      if (res.status === 400 || res.status === 403 || res.status === 404) {
        // Server bu qiymatni qabul qilmaydi: sababini ko'rsatamiz va uni qayta yubormaymiz
        const data = (await res.json().catch(() => null)) as { error?: unknown } | null
        discardEdit()
        // Rad etilgan qiymat saqlangandek ko'rinmasin: serverdagisi qaytadi (yangi o'zgarish yozilgan bo'lsa — tegilmaydi)
        if (!editsRef.current.has(fieldId)) {
          const saved: EditableCustomFieldValue | undefined = parseCustomFieldFormValues(dealRef.current?.customFields)[fieldId]
          setCustomFieldValues(prev => ({ ...prev, [fieldId]: saved ?? null }))
        }
        toast.error(typeof data?.error === 'string' ? DEAL_ERROR_TEXT[data.error] ?? data.error : ERROR_SAVE_CUSTOM_FIELD)
        return
      }

      if (!res.ok) {
        throw new Error(`HTTP error! status: ${res.status}`)
      }

      discardEdit()
      // Silently refetch deal data
      await onRefetch()
    } catch (err) {
      const isTimeout = err instanceof Error && err.name === 'AbortError'
      toast.error(isTimeout ? ERROR_TIMEOUT : ERROR_SAVE_CUSTOM_FIELD)
      if (!isTimeout) {
        Sentry.captureException(err, {
          tags: { component: 'DealDetailModal', action: 'save-custom-field' },
          extra: { dealId: targetDealId, fieldId, fieldType: edit.fieldType, value: edit.value },
        })
      }
    } finally {
      clearTimeout(timeoutId)
      inFlightRef.current.delete(edit)
      setSavingFields(prev => {
        const newSet = new Set(prev)
        newSet.delete(fieldId)
        return newSet
      })
    }
  }, [onRefetch])

  // Oyna yopilsa (Escape'da blur bo'lmaydi) yoki boshqa bitim ochilsa, saqlanmagan o'zgarishlar yuboriladi;
  // ketayotgan so'rovlar bekor qilinmaydi.
  useEffect(() => {
    if (!dealId) return
    const edits = editsRef.current

    return () => {
      edits.forEach((_edit, fieldId) => void performSave(dealId, fieldId))
      edits.clear()
    }
  }, [dealId, performSave])

  // Server qiymatlari yangilanganda saqlanmagan o'zgarishlar ustidan yozilmaydi
  if (deal !== prevDeal) {
    const isSameDeal = deal?.id === prevDeal?.id
    setPrevDeal(deal)
    if (!isSameDeal) setUnsavedValues({})
    if (deal) {
      setCustomFieldValues({ ...parseCustomFieldFormValues(deal.customFields), ...(isSameDeal ? unsavedValues : {}) })
    }
  }

  useEffect(() => {
    dealRef.current = deal
  }, [deal])

  const changeCustomFieldValue = useCallback(
    (fieldId: string, fieldType: CustomFieldType, value: EditableCustomFieldValue, isInvalid = false) => {
      // Raqam bo'lmagan matn ("5000-6000") "" bo'lib keladi: oyna yopilganda u saqlangan raqamni o'chirmasin
      if (isInvalid) editsRef.current.delete(fieldId)
      else editsRef.current.set(fieldId, { fieldType, value })
      setUnsavedValues(prev => ({ ...prev, [fieldId]: value }))
      setCustomFieldValues(prev => ({ ...prev, [fieldId]: value }))
    },
    []
  )

  const saveCustomFieldValue = useCallback(
    (fieldId: string) => {
      if (dealId) void performSave(dealId, fieldId)
    },
    [dealId, performSave]
  )

  return {
    customFieldValues,
    savingFields,
    changeCustomFieldValue,
    saveCustomFieldValue,
  }
}
