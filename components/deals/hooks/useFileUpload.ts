/**
 * File Upload Hook
 * 
 * Fayl yuklash uchun custom hook
 */

import { useState, useCallback, useRef } from 'react'
import * as Sentry from '@sentry/nextjs'
import { toast } from 'sonner'
import { api, ApiError } from '@/lib/client/api'
import type { FileUploadResult } from '../types'
import { getFileValidationError } from '../utils/validators'
import {
  API_UPLOAD,
  FETCH_TIMEOUT_MS,
  MAX_FILE_SIZE_BYTES,
  ACCEPTED_FILE_TYPES,
  ERROR_TIMEOUT,
  ERROR_UPLOAD_FILE,
  SUCCESS_FILE_UPLOADED,
} from '../constants'

interface UseFileUploadReturn {
  uploading: boolean
  uploadFile: (file: File) => Promise<FileUploadResult | null>
}

export function useFileUpload(): UseFileUploadReturn {
  const [uploading, setUploading] = useState(false)
  const abortControllerRef = useRef<AbortController | null>(null)

  const uploadFile = useCallback(async (file: File): Promise<FileUploadResult | null> => {
    // Validate file
    const acceptedTypes = ACCEPTED_FILE_TYPES.split(',')
    const validationError = getFileValidationError(file, MAX_FILE_SIZE_BYTES, acceptedTypes)
    
    if (validationError) {
      toast.error(validationError)
      return null
    }

    setUploading(true)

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
      const formData = new FormData()
      formData.append('file', file)

      const data = await api.request<FileUploadResult>(API_UPLOAD, {
        method: 'POST',
        body: formData,
        signal: abortControllerRef.current.signal,
      })
      clearTimeout(timeoutId)
      toast.success(SUCCESS_FILE_UPLOADED)
      
      // Server faqat saqlangan (o'zgartirilgan) nomli havolani qaytaradi
      return { url: data.url, text: file.name }
    } catch (err) {
      clearTimeout(timeoutId)

      if (timedOut) {
        toast.error(ERROR_TIMEOUT)
      } else if (err instanceof Error && err.name !== 'AbortError') {
        toast.error(err instanceof ApiError && err.status < 500 ? err.message : ERROR_UPLOAD_FILE)
        Sentry.captureException(err, {
          tags: { component: 'DealDetailModal', action: 'upload-file' },
          extra: { fileName: file.name, fileSize: file.size },
        })
      }
      
      return null
    } finally {
      setUploading(false)
    }
  }, [])

  return {
    uploading,
    uploadFile,
  }
}
