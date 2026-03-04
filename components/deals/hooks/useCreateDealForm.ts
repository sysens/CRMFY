'use client'

import React, { useState, useEffect, useCallback, useRef } from 'react'
import * as Sentry from '@sentry/nextjs'
import { toast } from 'sonner'
import { api } from '@/lib/client/api'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'

import type { CustomFieldDefinition, EditableCustomFieldValue } from '../types'

const FETCH_TIMEOUT_MS = 15000

export function useCreateDealForm() {
  const [title, setTitle] = useState('')
  const [contactName, setContactName] = useState('')
  const [value, setValue] = useState('')
  const [currency, setCurrency] = useState('USD')
  const [stageId, setStageId] = useState('')
  const [loading, setLoading] = useState(false)
  const [customFields, setCustomFields] = useState<CustomFieldDefinition[]>([])
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, EditableCustomFieldValue>>({})
  const [uploadingFieldId, setUploadingFieldId] = useState<string | null>(null)
  
  const abortControllerRef = useRef<AbortController | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    abortControllerRef.current = controller

    const timeoutId = setTimeout(() => {
      controller.abort()
    }, FETCH_TIMEOUT_MS)

    api.request<{ definitions?: CustomFieldDefinition[] }>(
      '/api/custom-fields/definitions?entityType=deal&serviceTypeKey=general',
      {
        signal: controller.signal,
      }
    )
      .then((data: { definitions?: CustomFieldDefinition[] }) => setCustomFields(data.definitions || []))
      .catch((err: unknown) => {
        if (!(err instanceof Error) || err.name !== 'AbortError') {
          Sentry.captureException(err, {
            tags: { component: 'CreateDealModal', action: 'fetch-custom-fields' },
          })
          toast.error("Maxsus maydonlarni yuklashda xatolik")
        }
      })
      .finally(() => clearTimeout(timeoutId))

    return () => {
      controller.abort()
      clearTimeout(timeoutId)
    }
  }, [])

  const setCustomFieldValue = useCallback((fieldId: string, fieldValue: EditableCustomFieldValue) => {
    setCustomFieldValues(prev => ({ ...prev, [fieldId]: fieldValue }))
  }, [])

  const handleFileUpload = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>, fieldId: string) => {
      const file = e.target.files?.[0]
      if (!file) return

      const formData = new FormData()
      formData.append('file', file)
      
      try {
        setUploadingFieldId(fieldId)
        const res = await fetchWithCsrf('/api/upload', {
          method: 'POST',
          body: formData
        })
        if (res.ok) {
          const data = await res.json()
          setCustomFieldValues(prev => ({ ...prev, [fieldId]: { url: data.url, text: data.text } }))
        } else {
          toast.error("Fayl yuklashda xatolik")
        }
      } catch (err) {
        Sentry.captureException(err, {
          tags: { component: 'CreateDealModal', action: 'upload-file' },
          extra: { fileName: file.name, fileSize: file.size },
        })
        toast.error("Fayl yuklashda xatolik")
      } finally {
        setUploadingFieldId(null)
      }
    },
    []
  )

  const resetForm = useCallback(() => {
    setTitle('')
    setContactName('')
    setValue('')
    setCurrency('USD')
    setStageId('')
    setCustomFieldValues({})
  }, [])

  return {
    title,
    setTitle,
    contactName,
    setContactName,
    value,
    setValue,
    currency,
    setCurrency,
    stageId,
    setStageId,
    loading,
    setLoading,
    customFields,
    customFieldValues,
    setCustomFieldValue,
    uploadingFieldId,
    handleFileUpload,
    resetForm,
  }
}
