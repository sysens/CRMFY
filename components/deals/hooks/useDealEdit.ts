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
import { valueToCents, centsToValue } from '../utils/formatters'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import {
  API_DEALS,
  FETCH_TIMEOUT_MS,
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
  const [editForm, setEditForm] = useState<DealEditForm>({
    title: deal?.title || '',
    value: deal ? centsToValue(deal.valueCents).toString() : '0',
    stageId: deal?.stageId || '',
  })
  const [saving, setSaving] = useState(false)
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({})
  
  const abortControllerRef = useRef<AbortController | null>(null)

  // Update form when deal changes
  useEffect(() => {
    if (deal) {
      setEditForm({
        title: deal.title,
        value: centsToValue(deal.valueCents).toString(),
        stageId: deal.stageId,
      })
    }
  }, [deal])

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
    const timeoutId = setTimeout(() => {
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
          valueCents: valueToCents(editForm.value),
          stageId: editForm.stageId,
        }),
        signal: abortControllerRef.current.signal,
      })

      clearTimeout(timeoutId)

      if (res.status === 409) {
        throw new DealVersionConflictError()
      }

      if (!res.ok) {
        const data = await res.json().catch(() => ({ error: `HTTP error! status: ${res.status}` }))
        const message = typeof data.error === 'string' ? data.error : `HTTP error! status: ${res.status}`
        throw new Error(message)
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
      } else if (err instanceof Error && err.name !== 'AbortError') {
        toast.error(ERROR_UPDATE_DEAL)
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
