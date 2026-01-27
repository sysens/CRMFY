'use client'

import { useState, useEffect } from 'react'
import * as Sentry from '@sentry/nextjs'
import { useSearchParams } from 'next/navigation'

export interface Pipeline {
  id: string
  name: string
  stages: { id: string; name: string; color: string; order: number; stageType: string }[]
}

interface UsePipelinesReturn {
  pipelines: Pipeline[]
  activePipelineId: string | null
  setActivePipelineId: (id: string) => void
  isLoading: boolean
}

export function usePipelines(): UsePipelinesReturn {
  const [pipelines, setPipelines] = useState<Pipeline[]>([])
  const [activePipelineId, setActivePipelineId] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  const searchParams = useSearchParams()
  const urlPipelineId = searchParams.get('pipelineId')

  useEffect(() => {
    async function fetchPipelines() {
      try {
        const res = await fetch('/api/pipelines')
        if (!res.ok) throw new Error('Failed to fetch pipelines')
        
        const contentType = res.headers.get('content-type')
        if (!contentType || !contentType.includes('application/json')) {
          throw new Error('Received non-JSON response from /api/pipelines')
        }
        
        const data = await res.json()
        if (data.pipelines && data.pipelines.length > 0) {
          setPipelines(data.pipelines)
          const initialPipelineId = urlPipelineId || data.pipelines[0].id
          setActivePipelineId(initialPipelineId)
        }
      } catch (err) {
        Sentry.captureException(err, {
          tags: { component: 'usePipelines', action: 'fetch' },
        })
      } finally {
        setIsLoading(false)
      }
    }
    
    fetchPipelines()
  }, [urlPipelineId])

  return {
    pipelines,
    activePipelineId,
    setActivePipelineId,
    isLoading,
  }
}
