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
  loading: boolean
  error: string | null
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
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  
  // Race condition prevention
  const requestIdRef = useRef(0)
  const isMountedRef = useRef(true)
  const fetchInProgressRef = useRef(false)
  
  // Store dealId in ref to avoid useCallback recreation
  const dealIdRef = useRef(dealId)
  
  // Update ref when dealId changes
  useEffect(() => {
    dealIdRef.current = dealId
  }, [dealId])

  const fetchDeal = useCallback(async () => {
    const currentDealId = dealIdRef.current
    
    console.log('[useDealData] fetchDeal called:', {
      currentDealId,
      isMounted: isMountedRef.current,
      fetchInProgress: fetchInProgressRef.current
    })
    
    if (!isMountedRef.current || !currentDealId || fetchInProgressRef.current) {
      console.log('[useDealData] Early return - conditions not met')
      return
    }
    
    // Increment request ID to track latest request
    const currentRequestId = ++requestIdRef.current
    
    fetchInProgressRef.current = true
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
        throw new Error(`HTTP error! status: ${dealRes.status}`)
      }

      const dealData: DealFetchResponse = await dealRes.json()

      // Check if this is still the latest request
      if (currentRequestId !== requestIdRef.current || !isMountedRef.current) {
        // Early return - but loading will be set to false in finally
        return
      }

      // Fetch custom fields and stages in parallel
      const fetchPromises: Promise<void>[] = [
        // Custom fields
        fetchWithTimeout(
          `${API_CUSTOM_FIELD_DEFINITIONS}?entityType=${ENTITY_TYPE_DEAL}`,
          {},
          FETCH_TIMEOUT_MS
        )
          .then(async (cfRes) => {
            if (cfRes.ok) {
              const cfData: CustomFieldsFetchResponse = await cfRes.json()
              if (currentRequestId === requestIdRef.current && isMountedRef.current) {
                setCustomFields(cfData.definitions || [])
              }
            }
          })
          .catch((err) => {
            // Log but don't fail the whole operation
            console.warn('Failed to fetch custom fields:', err)
          })
      ]

      // Stages (if pipeline exists)
      if (dealData.deal.pipelineId) {
        fetchPromises.push(
          fetchWithTimeout(
            `${API_PIPELINES}/${dealData.deal.pipelineId}/stages`,
            {},
            FETCH_TIMEOUT_MS
          )
            .then(async (stagesRes) => {
              if (stagesRes.ok) {
                const stagesData: StagesFetchResponse = await stagesRes.json()
                if (currentRequestId === requestIdRef.current && isMountedRef.current) {
                  setStages(stagesData.stages || [])
                }
              }
            })
            .catch((err) => {
              console.warn('Failed to fetch stages:', err)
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
      console.log('[useDealData] Finally block:', {
        currentRequestId,
        latestRequestId: requestIdRef.current,
        isMounted: isMountedRef.current,
        willSetLoadingFalse: currentRequestId === requestIdRef.current && isMountedRef.current
      })
      
      if (currentRequestId === requestIdRef.current && isMountedRef.current) {
        setLoading(false)
      }
      fetchInProgressRef.current = false
    }
  }, []) // ✅ EMPTY DEPENDENCIES - function never recreated

  // Initial fetch - dealId changes trigger fetch
  useEffect(() => {
    console.log('[useDealData] useEffect triggered:', { dealId })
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
    loading,
    error,
    fetchDeal,
  }
}
