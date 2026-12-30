'use client'

import { useCallback, useMemo, useState } from 'react'
import useSWR from 'swr'
import { useSearchParams, useRouter, usePathname } from 'next/navigation'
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
  hasError: boolean
  refetch: () => Promise<unknown>
}

const pipelinesFetcher = (url: string) =>
  api.request<{ pipelines: Pipeline[] }>(url).then((data) => {
    if (!data.pipelines || !Array.isArray(data.pipelines)) throw new Error('Invalid pipelines response')
    return data
  })

export function usePipelines(): UsePipelinesReturn {
  const { data, error, isLoading, mutate } = useSWR<{ pipelines: Pipeline[] }>('/api/pipelines?purpose=deals', pipelinesFetcher, {
    revalidateOnFocus: false,
    shouldRetryOnError: false,
  })

  const pipelines = useMemo(() => data?.pipelines ?? [], [data?.pipelines])
  const [preferredPipelineId, setPreferredPipelineId] = useState<string | null>(null)

  const searchParams = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const urlPipelineId = searchParams?.get('pipelineId')

  const activePipelineId = useMemo(() => {
    if (!pipelines.length) return null
    if (urlPipelineId && pipelines.some((pipeline) => pipeline.id === urlPipelineId)) {
      return urlPipelineId
    }
    if (preferredPipelineId && pipelines.some((pipeline) => pipeline.id === preferredPipelineId)) {
      return preferredPipelineId
    }
    return pipelines[0].id
  }, [pipelines, preferredPipelineId, urlPipelineId])

  const setActivePipelineId = useCallback(
    (id: string) => {
      setPreferredPipelineId(id)
      const params = new URLSearchParams(searchParams?.toString() ?? '')
      params.set('pipelineId', id)
      if (id !== activePipelineId) {
        // Bosqich va ochiq bitim faqat oldingi voronkaga tegishli: qolsa, server 400 qaytaradi
        params.delete('stageId')
        params.delete('id')
      }
      router.replace(`${pathname ?? '/deals'}?${params.toString()}`)
    },
    [activePipelineId, searchParams, router, pathname]
  )

  return {
    pipelines,
    activePipelineId,
    setActivePipelineId,
    isLoading,
    hasError: Boolean(error),
    refetch: mutate,
  }
}
