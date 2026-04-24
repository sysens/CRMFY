'use client'

import { useEffect, useMemo, useState } from 'react'
import useSWR, { mutate as globalMutate } from 'swr'
import { api } from '@/lib/client/api'
import type { OrgUnitScopeOption, Pipeline, Stage, StageRow, StageType } from './types'
import { DEFAULT_STAGE_COLOR, PIPELINES_KEY } from './types'

const pipelinesFetcher = (url: string) =>
  fetch(url, { credentials: 'include' }).then(async (res) => {
    const body = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(body.error || 'Failed to load pipelines')
    return body
  })

export function usePipelinesSettings() {
  const { data, error: swrError, isLoading, isValidating } = useSWR<{ pipelines: Pipeline[] }>(
    PIPELINES_KEY,
    pipelinesFetcher,
    { revalidateOnFocus: false }
  )
  const pipelines = useMemo(() => data?.pipelines ?? [], [data?.pipelines])

  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const displayError =
    error ?? (swrError ? (swrError instanceof Error ? swrError.message : 'Failed to load pipelines') : null)

  const [selectedPipelineId, setSelectedPipelineId] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [stageTypeFilter, setStageTypeFilter] = useState<StageType | 'all'>('all')
  const [rowsPerPage, setRowsPerPage] = useState(10)
  const [stagePage, setStagePage] = useState(0)

  const [newPipelineName, setNewPipelineName] = useState('')
  const [newPipelineOrgUnitId, setNewPipelineOrgUnitId] = useState('')
  const [creatingPipeline, setCreatingPipeline] = useState(false)
  const [deletingPipelineId, setDeletingPipelineId] = useState<string | null>(null)
  const [renamingPipelineId, setRenamingPipelineId] = useState<string | null>(null)
  const [pipelineNames, setPipelineNames] = useState<Record<string, string>>({})
  const [orgUnits, setOrgUnits] = useState<OrgUnitScopeOption[]>([])

  const [selectedStageIds, setSelectedStageIds] = useState<string[]>([])
  const [addStageOpen, setAddStageOpen] = useState(false)
  const [addStagePipelineId, setAddStagePipelineId] = useState<string | null>(null)
  const [addStageName, setAddStageName] = useState('')
  const [addStageColor, setAddStageColor] = useState(DEFAULT_STAGE_COLOR)
  const [addStageType, setAddStageType] = useState<StageType>('normal')
  const [savingStageId, setSavingStageId] = useState<string | null>(null)
  const [deletingStageId, setDeletingStageId] = useState<string | null>(null)

  const [editStage, setEditStage] = useState<StageRow | null>(null)
  const [editStageName, setEditStageName] = useState('')
  const [editStageColor, setEditStageColor] = useState(DEFAULT_STAGE_COLOR)
  const [editStageType, setEditStageType] = useState<StageType>('normal')
  const [editStageOrder, setEditStageOrder] = useState(0)

  const [editPipelineId, setEditPipelineId] = useState<string | null>(null)
  const [editPipelineName, setEditPipelineName] = useState('')
  const [editPipelineOrgUnitId, setEditPipelineOrgUnitId] = useState('')

  const hasData = pipelines.length > 0

  useEffect(() => {
    if (pipelines.length === 0) return
    setPipelineNames((prev) => {
      const next: Record<string, string> = {}
      pipelines.forEach((p) => {
        next[p.id] = prev[p.id] ?? p.name
      })
      return next
    })
  }, [pipelines])

  useEffect(() => {
    void fetch('/api/org-structure', { credentials: 'include' })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(body.error || "Failed to load org units")
        return body
      })
      .then((body: { flatUnits?: OrgUnitScopeOption[] }) => {
        const nextUnits = (body.flatUnits ?? []).filter((unit) => unit.type === 'DEPARTMENT')
        setOrgUnits(nextUnits)
        setNewPipelineOrgUnitId((prev) => prev || nextUnits[0]?.id || '')
      })
      .catch(() => {
        setOrgUnits([])
      })
  }, [])

  useEffect(() => {
    if (selectedPipelineId && !pipelines.some((p) => p.id === selectedPipelineId)) {
      setSelectedPipelineId(pipelines[0]?.id ?? null)
    }
    if (!selectedPipelineId && pipelines.length > 0) {
      setSelectedPipelineId(pipelines[0].id)
    }
  }, [pipelines, selectedPipelineId])

  const revalidate = () => globalMutate(PIPELINES_KEY)

  const selectedPipeline = useMemo(
    () => pipelines.find((p) => p.id === selectedPipelineId) ?? null,
    [pipelines, selectedPipelineId]
  )

  const filteredStages = useMemo(() => {
    if (!selectedPipeline) return []
    let list = selectedPipeline.stages
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase()
      list = list.filter((s) => s.name.toLowerCase().includes(q))
    }
    if (stageTypeFilter !== 'all') {
      list = list.filter((s) => s.stageType === stageTypeFilter)
    }
    return list
  }, [selectedPipeline, searchQuery, stageTypeFilter])

  const paginatedStages = useMemo(() => {
    const start = stagePage * rowsPerPage
    return filteredStages.slice(start, start + rowsPerPage)
  }, [filteredStages, stagePage, rowsPerPage])

  const totalStagePages = Math.max(1, Math.ceil(filteredStages.length / rowsPerPage))

  const toggleStageSelection = (id: string) => {
    setSelectedStageIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const toggleAllStages = () => {
    const ids = paginatedStages.map((s) => s.id)
    setSelectedStageIds((prev) => (prev.length === ids.length ? [] : ids))
  }

  const handleCreatePipeline = async () => {
    if (!newPipelineName.trim()) return
    setCreatingPipeline(true)
    setError(null)
    try {
      await api.request('/api/pipelines', {
        method: 'POST',
        body: JSON.stringify({
          name: newPipelineName.trim(),
          orgUnitId: newPipelineOrgUnitId || null,
        }),
      })
      setNewPipelineName('')
      setNewPipelineOrgUnitId(orgUnits[0]?.id || '')
      await revalidate()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create pipeline')
    } finally {
      setCreatingPipeline(false)
    }
  }

  const handleRenamePipeline = async (id: string) => {
    const nextName = (id === editPipelineId ? editPipelineName : pipelineNames[id])?.trim()
    const nextOrgUnitId =
      id === editPipelineId
        ? editPipelineOrgUnitId
        : pipelines.find((pipeline) => pipeline.id === id)?.orgUnitId ?? ''
    if (!nextName) return
    setRenamingPipelineId(id)
    setError(null)
    try {
      await api.request(`/api/pipelines/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: nextName, orgUnitId: nextOrgUnitId || null }),
      })
      setEditPipelineId(null)
      setEditPipelineName('')
      setEditPipelineOrgUnitId('')
      await revalidate()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to rename pipeline')
    } finally {
      setRenamingPipelineId(null)
    }
  }

  const handleDeletePipeline = async (id: string) => {
    setDeletingPipelineId(id)
    setError(null)
    try {
      await api.request(`/api/pipelines/${id}`, { method: 'DELETE' })
      if (selectedPipelineId === id) setSelectedPipelineId(pipelines.find((p) => p.id !== id)?.id ?? null)
      await revalidate()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete pipeline')
    } finally {
      setDeletingPipelineId(null)
    }
  }

  const handleCreateStage = async () => {
    const pipelineId = addStagePipelineId ?? selectedPipelineId
    if (!pipelineId || !addStageName.trim()) return
    setSavingStageId('new')
    setError(null)
    try {
      await api.request(`/api/pipelines/${pipelineId}/stages`, {
        method: 'POST',
        body: JSON.stringify({
          name: addStageName.trim(),
          color: addStageColor || DEFAULT_STAGE_COLOR,
          stageType: addStageType || 'normal',
        }),
      })
      setAddStageOpen(false)
      setAddStagePipelineId(null)
      setAddStageName('')
      setAddStageColor(DEFAULT_STAGE_COLOR)
      setAddStageType('normal')
      await revalidate()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create stage')
    } finally {
      setSavingStageId(null)
    }
  }

  const handleUpdateStage = async () => {
    if (!editStage) return
    const payload: Partial<Stage> = {}
    if (editStageName.trim() && editStageName !== editStage.name) payload.name = editStageName.trim()
    if (editStageColor !== editStage.color) payload.color = editStageColor
    if (editStageType !== editStage.stageType) payload.stageType = editStageType
    if (editStageOrder !== editStage.order) payload.order = editStageOrder
    if (Object.keys(payload).length === 0) {
      setEditStage(null)
      return
    }
    setSavingStageId(editStage.id)
    setError(null)
    try {
      await api.request(`/api/stages/${editStage.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      })
      setEditStage(null)
      await revalidate()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update stage')
    } finally {
      setSavingStageId(null)
    }
  }

  const handleDeleteStage = async (stageId: string) => {
    setDeletingStageId(stageId)
    setError(null)
    try {
      await api.request(`/api/stages/${stageId}`, { method: 'DELETE' })
      await revalidate()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete stage')
    } finally {
      setDeletingStageId(null)
    }
  }

  const openEditStage = (row: StageRow) => {
    setEditStage(row)
    setEditStageName(row.name)
    setEditStageColor(row.color || DEFAULT_STAGE_COLOR)
    setEditStageType(row.stageType || 'normal')
    setEditStageOrder(row.order)
  }

  const openEditPipeline = (p: Pipeline) => {
    setEditPipelineId(p.id)
    setEditPipelineName(pipelineNames[p.id] ?? p.name)
    setEditPipelineOrgUnitId(p.orgUnit?.type === 'DEPARTMENT' ? p.orgUnitId ?? '' : orgUnits[0]?.id ?? '')
  }

  return {
    pipelines,
    pipelineNames,
    selectedPipelineId,
    setSelectedPipelineId,
    selectedPipeline,
    hasData,
    isLoading,
    isValidating,
    refreshing,
    setRefreshing,
    revalidate,
    displayError,
    searchQuery,
    setSearchQuery,
    stageTypeFilter,
    setStageTypeFilter,
    rowsPerPage,
    setRowsPerPage,
    stagePage,
    setStagePage,
    filteredStages,
    paginatedStages,
    totalStagePages,
    newPipelineName,
    setNewPipelineName,
    newPipelineOrgUnitId,
    setNewPipelineOrgUnitId,
    orgUnits,
    creatingPipeline,
    handleCreatePipeline,
    deletingPipelineId,
    renamingPipelineId,
    handleRenamePipeline,
    handleDeletePipeline,
    editPipelineId,
    editPipelineName,
    editPipelineOrgUnitId,
    setEditPipelineName,
    setEditPipelineOrgUnitId,
    setEditPipelineId,
    openEditPipeline,
    selectedStageIds,
    toggleStageSelection,
    toggleAllStages,
    addStageOpen,
    setAddStageOpen,
    addStagePipelineId,
    setAddStagePipelineId,
    addStageName,
    setAddStageName,
    addStageColor,
    setAddStageColor,
    addStageType,
    setAddStageType,
    handleCreateStage,
    savingStageId,
    deletingStageId,
    handleDeleteStage,
    editStage,
    setEditStage,
    editStageName,
    setEditStageName,
    editStageColor,
    setEditStageColor,
    editStageType,
    setEditStageType,
    editStageOrder,
    setEditStageOrder,
    handleUpdateStage,
    openEditStage,
  }
}
