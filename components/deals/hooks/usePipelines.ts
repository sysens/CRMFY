'use client'

import { useState, useEffect } from 'react'
import useSWR from 'swr'
import { useSearchParams } from 'next/navigation'
import { api } from '@/lib/client/api'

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

const pipelinesFetcher = (url: string) =>
  api.request<{ pipelines: Pipeline[] }>(url).then((data) => {
    if (!data.pipelines || !Array.isArray(data.pipelines)) throw new Error('Invalid pipelines response')
    return data
  })

export function usePipelines(): UsePipelinesReturn {
  const { data, isLoading } = useSWR<{ pipelines: Pipeline[] }>('/api/pipelines', pipelinesFetcher, {
    revalidateOnFocus: false,
  })

  const pipelines = data?.pipelines ?? []
  const [activePipelineId, setActivePipelineId] = useState<string | null>(null)

  const searchParams = useSearchParams()
  const urlPipelineId = searchParams.get('pipelineId')

  useEffect(() => {
    if (!pipelines.length) return
    setActivePipelineId((prev) => {
      if (urlPipelineId && pipelines.some((p) => p.id === urlPipelineId)) return urlPipelineId
      if (prev && pipelines.some((p) => p.id === prev)) return prev
      return pipelines[0].id
    })
  }, [pipelines, urlPipelineId])

  return {
    pipelines,
    activePipelineId,
    setActivePipelineId,
    isLoading,
  }
}
