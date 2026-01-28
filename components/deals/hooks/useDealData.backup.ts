/**
 * Deal Data Hook
 * 
 * Bitim ma'lumotlarini yuklash va boshqarish uchun custom hook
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

export function useDealData({ dealId }: UseDealDataProps): UseDealDataReturn {
  const [deal, setDeal] = useState<Deal | null>(null)
  const [stages, setStages] = useState<Stage[]>([])
  const [customFields, setCustomFields] = useState<CustomFieldDefinition[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  
  const abortControllerRef = useRef<AbortController | null>(null)
  const isMountedRef = useRef(true)
  const fetchInProgressRef = useRef(false)

  const fetchDeal = useCallback(async () => {
    if (!isMountedRef.current || !dealId || fetchInProgressRef.current) return
    
    fetchInProgressRef.current = true
    setLoading(true)
    setError(null)

    // Cancel previous request
    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
    }

    abortControllerRef.current = new AbortController()
    const timeoutId = setTimeout(() => {
      abortControllerRef.current?.abort()
    }, FETCH_TIMEOUT_MS)

    try {
      // Fetch deal and custom fields in parallel
      const [dealRes, cfRes] = await Promise.all([
        fetch(`${API_DEALS}/${dealId}`, { signal: abortControllerRef.current.signal }),
        fetch(`${API_CUSTOM_FIELD_DEFINITIONS}?entityType=${ENTITY_TYPE_DEAL}`, { signal: abortControllerRef.current.signal })
      ])

      if (!dealRes.ok) {
        throw new Error(`HTTP error! status: ${dealRes.status}`)
      }

      const dealData: DealFetchResponse = await dealRes.json()

      if (!isMountedRef.current) return

      setDeal(dealData.deal)

      if (cfRes.ok) {
        const cfData: CustomFieldsFetchResponse = await cfRes.json()
        if (isMountedRef.current) {
          setCustomFields(cfData.definitions || [])
        }
      }

      // Fetch stages for this pipeline
      if (dealData.deal.pipelineId) {
        const stagesRes = await fetch(
          `${API_PIPELINES}/${dealData.deal.pipelineId}/stages`,
          { signal: abortControllerRef.current.signal }
        )

        if (stagesRes.ok) {
          const stagesData: StagesFetchResponse = await stagesRes.json()
          if (isMountedRef.current) {
            setStages(stagesData.stages || [])
          }
        }
      }

      clearTimeout(timeoutId)
    } catch (err) {
      clearTimeout(timeoutId)

      if (!isMountedRef.current) return

      // Handle different error types
      if (err instanceof Error) {
        if (err.name === 'AbortError') {
          // Ignore abort errors - they're intentional
          return
        } else if (err.message.includes('fetch')) {
          setError(ERROR_NETWORK)
          toast.error(ERROR_NETWORK)
        } else {
          setError(ERROR_LOAD_DEAL)
          toast.error(ERROR_LOAD_DEAL)
        }
      } else {
        setError(ERROR_LOAD_DEAL)
        toast.error(ERROR_LOAD_DEAL)
      }

      Sentry.captureException(err, {
        tags: { component: 'DealDetailModal', action: 'fetch-deal' },
        extra: { dealId },
      })
    } finally {
      if (isMountedRef.current) {
        setLoading(false)
      }
      fetchInProgressRef.current = false
    }
  }, [dealId])

  // Initial fetch - only when dealId changes
  useEffect(() => {
    if (dealId) {
      fetchDeal()
    }
  }, [dealId]) // Only dealId, not fetchDeal

  // Cleanup
  useEffect(() => {
    return () => {
      isMountedRef.current = false
      if (abortControllerRef.current) {
        abortControllerRef.current.abort()
      }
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
