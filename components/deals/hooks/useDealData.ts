/**
 * Deal Data Hook - OPTIMIZED VERSION
 * 
 * Bitim ma'lumotlarini yuklash va boshqarish uchun custom hook
 * 
 * FIXES:
 * - Race condition prevention
 * - Proper timeout cleanup
 * - Better error handling
 * - Parallel stages fetch
 * - Correct useEffect dependencies
 */

import { useState, useCallback, useEffect, useRef } from 'react'
import * as Sentry from '@sentry/nextjs'
import { toast } from 'sonner'
import { api, ApiError } from '@/lib/client/api'
import type { 
  Deal, 
  Stage, 
  CustomFieldDefinition,
  DealFetchResponse,
  StagesFetchResponse,
  CustomFieldsFetchResponse
} from '../types'
import {
  API_DEALS,
  API_PIPELINES,
  API_CUSTOM_FIELD_DEFINITIONS,
  FETCH_TIMEOUT_MS,
  ERROR_DEAL_FORBIDDEN,
  ERROR_DEAL_NOT_FOUND,
  ERROR_LOAD_DEAL,
  ERROR_NETWORK,
  ERROR_TIMEOUT,
  ENTITY_TYPE_DEAL
} from '../constants'

interface UseDealDataProps {
  dealId: string
}

interface UseDealDataReturn {
  deal: Deal | null
  stages: Stage[]
  customFields: CustomFieldDefinition[]
  /** Maydonlar ro'yxati yuklanmadi (bo'sh ro'yxat "maydon yo'q" degani emas) */
  customFieldsFailed: boolean
  loading: boolean
  error: string | null
  /** Ruxsat yo'q yoki bitim o'chirilgan bo'lsa qayta urinish foydasiz */
  canRetry: boolean
  fetchDeal: () => Promise<void>
}

/**
 * Fetch timeout bilan
 */
async function fetchWithTimeout(
  url: string, 
  options: RequestInit, 
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs)
  
  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal
    })
    return response
  } finally {
    clearTimeout(timeoutId)
  }
}

export function useDealData({ dealId }: UseDealDataProps): UseDealDataReturn {
  const [deal, setDeal] = useState<Deal | null>(null)
  const [stages, setStages] = useState<Stage[]>([])
  const [customFields, setCustomFields] = useState<CustomFieldDefinition[]>([])
  const [customFieldsFailed, setCustomFieldsFailed] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [canRetry, setCanRetry] = useState(true)
  
  // Race condition prevention
  const requestIdRef = useRef(0)
  const isMountedRef = useRef(true)
  
  // Store dealId in ref to avoid useCallback recreation
  const dealIdRef = useRef(dealId)
  
  // Update ref when dealId changes
  useEffect(() => {
    dealIdRef.current = dealId
  }, [dealId])

  const fetchDeal = useCallback(async () => {
    const currentDealId = dealIdRef.current

    if (!isMountedRef.current || !currentDealId) {
      return
    }
    
    // Increment request ID to track latest request: eng oxirgi so'rov natijasi qo'llanadi
    const currentRequestId = ++requestIdRef.current
    
    setLoading(true)
    setError(null)

    try {
      // Fetch deal data
      const dealRes = await fetchWithTimeout(
        `${API_DEALS}/${currentDealId}`,
        {},
        FETCH_TIMEOUT_MS
      )

      if (!dealRes.ok) {
        throw new ApiError(`HTTP error! status: ${dealRes.status}`, dealRes.status)
      }

      const dealData: DealFetchResponse = await dealRes.json()

      // Check if this is still the latest request
      if (currentRequestId !== requestIdRef.current || !isMountedRef.current) {
        // Early return - but loading will be set to false in finally
        return
      }

      const serviceTypeKey = dealData.deal.serviceType?.key ?? 'general'

      // Fetch custom fields and stages in parallel
      const fetchPromises: Promise<void>[] = [
        // Custom fields
        fetchWithTimeout(
          `${API_CUSTOM_FIELD_DEFINITIONS}?entityType=${ENTITY_TYPE_DEAL}&serviceTypeKey=${encodeURIComponent(serviceTypeKey)}`,
          {},
          FETCH_TIMEOUT_MS
        )
          .then(async (cfRes) => {
            if (!cfRes.ok) throw new Error(`HTTP error! status: ${cfRes.status}`)
            const cfData: CustomFieldsFetchResponse = await cfRes.json()
            if (currentRequestId === requestIdRef.current && isMountedRef.current) {
              setCustomFields(cfData.definitions || [])
              setCustomFieldsFailed(false)
            }
          })
          .catch((err) => {
            // Log but don't fail the whole operation
            console.warn('Failed to fetch custom fields:', err)
            if (currentRequestId === requestIdRef.current && isMountedRef.current) {
              setCustomFieldsFailed(true)
            }
          })
      ]

      // Stages (if pipeline exists)
      if (dealData.deal.pipelineId) {
        fetchPromises.push(
          api.request<StagesFetchResponse>(`${API_PIPELINES}/${dealData.deal.pipelineId}/stages`)
            .then((stagesData) => {
              if (currentRequestId === requestIdRef.current && isMountedRef.current) {
                setStages(stagesData.stages || [])
              }
            })
            .catch((err) => {
              if (!(err instanceof ApiError)) {
                console.warn('Failed to fetch stages:', err)
              }
            })
        )
      }

      // Wait for all parallel fetches
      await Promise.allSettled(fetchPromises)

      // Set deal data last (after checking request ID again)
      if (currentRequestId === requestIdRef.current && isMountedRef.current) {
        setDeal(dealData.deal)
      }

    } catch (err) {
      // Only handle error if this is still the latest request
      if (currentRequestId !== requestIdRef.current || !isMountedRef.current) {
        return
      }

      const status = err instanceof ApiError ? err.status : null
      const denied = status === 403 || status === 404
      setCanRetry(!denied)
      if (denied) {
        const deniedMessage = status === 403 ? ERROR_DEAL_FORBIDDEN : ERROR_DEAL_NOT_FOUND
        setError(deniedMessage)
        toast.error(deniedMessage)
        return
      }

      // Classify error type
      let errorMessage = ERROR_LOAD_DEAL
      
      if (err instanceof Error) {
        if (err.name === 'AbortError') {
          errorMessage = ERROR_TIMEOUT
        } else if (err.message.includes('Failed to fetch') || err.message.includes('NetworkError')) {
          errorMessage = ERROR_NETWORK
        }
      }

      setError(errorMessage)
      toast.error(errorMessage)

      Sentry.captureException(err, {
        tags: { 
          component: 'DealDetailModal', 
          action: 'fetch-deal',
          errorType: err instanceof Error ? err.name : 'unknown'
        },
        extra: { 
          dealId: currentDealId,
          requestId: currentRequestId
        },
      })
    } finally {
      if (currentRequestId === requestIdRef.current && isMountedRef.current) {
        setLoading(false)
      }
    }
  }, []) // ✅ EMPTY DEPENDENCIES - function never recreated

  // Initial fetch - dealId changes trigger fetch
  useEffect(() => {
    if (dealId) {
      fetchDeal()
    }
  }, [dealId, fetchDeal]) // ✅ fetchDeal is stable now (empty deps)

  // Cleanup
  useEffect(() => {
    isMountedRef.current = true // ✅ Mount'da true qilish
    
    return () => {
      isMountedRef.current = false
    }
  }, [])

  return {
    deal,
    stages,
    customFields,
    customFieldsFailed,
    loading,
    error,
    canRetry,
    fetchDeal,
  }
}
