/**
 * Deal Edit Hook
 * 
 * Bitimni tahrirlash uchun custom hook
 */

import { useState, useCallback, useRef, useEffect } from 'react'
import * as Sentry from '@sentry/nextjs'
import { toast } from 'sonner'
import type { Deal, DealEditForm } from '../types'
import { validateDealEdit } from '../utils/validators'
import { parseMoneyInputToCents, centsToValue } from '../utils/formatters'
import { ApiError } from '@/lib/client/api'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import { currencyToSelectValue, DEFAULT_CURRENCY_CODE } from '@/lib/currency'
import {
  API_DEALS,
  FETCH_TIMEOUT_MS,
  DEAL_ERROR_TEXT,
  ERROR_TIMEOUT,
  ERROR_UPDATE_DEAL,
  ERROR_DEAL_VERSION_CONFLICT,
  SUCCESS_DEAL_UPDATED,
} from '../constants'

/** Server optimistic locking xatosi (HTTP 409) */
class DealVersionConflictError extends Error {
  constructor() {
    super('Deal version conflict')
    this.name = 'DealVersionConflictError'
  }
}

function toEditForm(deal: Deal): DealEditForm {
  return {
    title: deal.title,
    value: centsToValue(deal.valueCents).toString(),
    currency: currencyToSelectValue(deal.currency),
    stageId: deal.stageId,
  }
}

interface UseDealEditProps {
  deal: Deal | null
  onUpdated?: () => void
  onRefetch: () => Promise<void>
}

interface UseDealEditReturn {
  isEditing: boolean
  setIsEditing: (editing: boolean) => void
  editForm: DealEditForm
  setEditForm: React.Dispatch<React.SetStateAction<DealEditForm>>
  saving: boolean
  handleSave: () => Promise<void>
  validationErrors: Record<string, string>
}

export function useDealEdit({
  deal,
  onUpdated,
  onRefetch,
}: UseDealEditProps): UseDealEditReturn {
  const [isEditing, setIsEditing] = useState(false)
  const [editForm, setEditForm] = useState<DealEditForm>(() =>
    deal ? toEditForm(deal) : { title: '', value: '0', currency: DEFAULT_CURRENCY_CODE, stageId: '' }
  )
  const [saving, setSaving] = useState(false)
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({})
  
  const abortControllerRef = useRef<AbortController | null>(null)
  /** Forma oxirgi marta moslangan server holati */
  const syncedRef = useRef<{ dealId: string; form: DealEditForm } | null>(null)

  // Bitim qayta yuklansa, tahrirlash paytida foydalanuvchi o'zgartirgan maydonlar saqlanib qoladi,
  // tegilmaganlari yangi server qiymatini oladi. Tahrirlash yopilganda forma to'liq tiklanadi.
  useEffect(() => {
    if (!deal) return
    const next = toEditForm(deal)
    const synced = syncedRef.current
    syncedRef.current = { dealId: deal.id, form: next }

    setEditForm((current) => {
      if (!isEditing || synced?.dealId !== deal.id) return next
      return {
        title: current.title === synced.form.title ? next.title : current.title,
        value: current.value === synced.form.value ? next.value : current.value,
        currency: current.currency === synced.form.currency ? next.currency : current.currency,
        stageId: current.stageId === synced.form.stageId ? next.stageId : current.stageId,
      }
    })
  }, [deal, isEditing])

  const handleSave = useCallback(async () => {
    if (!deal) return

    // Validate
    const validation = validateDealEdit(editForm)
    if (!validation.success) {
      const errors = validation.errors || {}
      setValidationErrors(errors)
      const firstError = Object.values(errors)[0]
      if (firstError) toast.error(firstError)
      return
    }

    setValidationErrors({})
    setSaving(true)

    // Cancel previous request
    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
    }

    abortControllerRef.current = new AbortController()
    let timedOut = false
    const timeoutId = setTimeout(() => {
      timedOut = true
      abortControllerRef.current?.abort()
    }, FETCH_TIMEOUT_MS)

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      // Optimistic locking: server versiya mos kelmasa 409 VERSION_CONFLICT qaytaradi.
      if (typeof deal.version === 'number' && Number.isFinite(deal.version)) {
        headers['x-deal-version'] = String(deal.version)
      }

      const res = await fetchWithCsrf(`${API_DEALS}/${deal.id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          title: editForm.title.trim(),
          valueCents: parseMoneyInputToCents(editForm.value),
          // O'zgarmagan valyuta yuborilmaydi: ro'yxatda yo'q eski valyutani server rad etadi
          ...(editForm.currency !== currencyToSelectValue(deal.currency) ? { currency: editForm.currency } : {}),
          stageId: editForm.stageId,
        }),
        signal: abortControllerRef.current.signal,
      })

      clearTimeout(timeoutId)

      if (res.status === 409) {
        throw new DealVersionConflictError()
      }

      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: unknown } | null
        throw new ApiError(typeof data?.error === 'string' && data.error ? data.error : ERROR_UPDATE_DEAL, res.status)
      }

      setIsEditing(false)
      toast.success(SUCCESS_DEAL_UPDATED)
      await onRefetch()
      onUpdated?.()
    } catch (err) {
      clearTimeout(timeoutId)

      if (err instanceof DealVersionConflictError) {
        // Bitim boshqa foydalanuvchi tomonidan o'zgartirilgan: yangi ma'lumotlarni yuklaymiz,
        // tahrirlash rejimi ochiq qoladi — foydalanuvchi qayta urinib ko'rishi mumkin.
        toast.error(ERROR_DEAL_VERSION_CONFLICT)
        try {
          await onRefetch()
          onUpdated?.()
        } catch (refetchErr) {
          Sentry.captureException(refetchErr, {
            tags: { component: 'DealDetailModal', action: 'refetch-after-conflict' },
            extra: { dealId: deal.id },
          })
        }
      } else if (timedOut) {
        toast.error(ERROR_TIMEOUT)
      } else if (err instanceof Error && err.name !== 'AbortError') {
        toast.error(
          err instanceof ApiError && err.status < 500 ? DEAL_ERROR_TEXT[err.message] ?? err.message : ERROR_UPDATE_DEAL
        )
        Sentry.captureException(err, {
          tags: { component: 'DealDetailModal', action: 'update-deal' },
          extra: { dealId: deal.id, editForm },
        })
      }
    } finally {
      setSaving(false)
    }
  }, [deal, editForm, onRefetch, onUpdated])

  return {
    isEditing,
    setIsEditing,
    editForm,
    setEditForm,
    saving,
    handleSave,
    validationErrors,
  }
}
