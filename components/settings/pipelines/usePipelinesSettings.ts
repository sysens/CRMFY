'use client'

import { useEffect, useMemo, useState } from 'react'
import useSWR from 'swr'
import { toast } from 'sonner'
import { useConfirmDialog } from '@/components/ui/confirm-dialog'
import { api } from '@/lib/client/api'
import type { OrgUnitScopeOption, Pipeline, PipelineEntityType, Stage, StageRow, StageType } from './types'
import { DEFAULT_STAGE_COLOR, PIPELINES_KEY } from './types'
import { useUnsavedChanges } from '../unsaved-changes'

const HEX_COLOR_PATTERN = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i
const INVALID_COLOR_MESSAGE = "Rang noto'g'ri: #3b82f6 ko'rinishida yozing"

const pipelinesFetcher = (url: string) =>
  fetch(url, { credentials: 'include' }).then(async (res) => {
    const body = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(body.error || "Voronkalarni yuklab bo'lmadi")
    return body
  })

export function usePipelinesSettings() {
  const { confirmAsync } = useConfirmDialog()
  const { data, error: swrError, isLoading, isValidating, mutate } = useSWR<{ pipelines: Pipeline[] }>(
    PIPELINES_KEY,
    pipelinesFetcher,
    { revalidateOnFocus: false }
  )
  const pipelines = useMemo(() => data?.pipelines ?? [], [data?.pipelines])

  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const displayError =
    error ?? (swrError ? (swrError instanceof Error ? swrError.message : "Voronkalarni yuklab bo'lmadi") : null)

  const [selectedPipelineId, setSelectedPipelineId] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [stageTypeFilter, setStageTypeFilter] = useState<StageType | 'all'>('all')
  const [rowsPerPage, setRowsPerPage] = useState(10)
  const [stagePage, setStagePage] = useState(0)

  const [newPipelineName, setNewPipelineName] = useState('')
  const [newPipelineOrgUnitId, setNewPipelineOrgUnitId] = useState('')
  const [newPipelineEntityType, setNewPipelineEntityType] = useState<PipelineEntityType>('deals')
  const [creatingPipeline, setCreatingPipeline] = useState(false)
  const [deletingPipelineId, setDeletingPipelineId] = useState<string | null>(null)
  const [renamingPipelineId, setRenamingPipelineId] = useState<string | null>(null)
  const [orgUnits, setOrgUnits] = useState<OrgUnitScopeOption[]>([])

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
    void fetch('/api/org-structure', { credentials: 'include' })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(body.error || "Bo'limlarni yuklab bo'lmadi")
        return body
      })
      .then((body: { flatUnits?: OrgUnitScopeOption[] }) => {
        const units = body.flatUnits ?? []
        // Ildiz bo'g'in oxirida: yangi voronka uchun standart tanlov birinchi bo'lim bo'lib qoladi.
        // Ildizdagi voronkani bo'lim xodimlari ko'rmaydi — faqat "Bo'limsiz" xodimlar va boshqaruvchilar
        const nextUnits = [
          ...units.filter((unit) => unit.type === 'DEPARTMENT'),
          ...units.filter((unit) => unit.type === 'ROOT').map((unit) => ({ ...unit, name: "Bo'limsiz" })),
        ]
        setOrgUnits(nextUnits)
        setNewPipelineOrgUnitId((prev) => prev || nextUnits[0]?.id || '')
      })
      .catch(() => {
        setOrgUnits([])
      })
  }, [])

  const fallbackPipelineId = pipelines[0]?.id ?? null
  if (selectedPipelineId !== fallbackPipelineId && !pipelines.some((p) => p.id === selectedPipelineId)) {
    setSelectedPipelineId(fallbackPipelineId)
  }

  const revalidate = () => mutate()

  const selectedPipeline = useMemo(
    () => pipelines.find((p) => p.id === selectedPipelineId) ?? null,
    [pipelines, selectedPipelineId]
  )

  const filteredStages = useMemo(() => {
    if (!selectedPipeline) return []
    // "Tartib" — voronkadagi o'rin: bazadagi eski raqamlar takror yoki 0 dan boshlangan bo'lishi mumkin
    let list = selectedPipeline.stages.map((stage, index) => ({ ...stage, order: index + 1 }))
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase()
      list = list.filter((s) => s.name.toLowerCase().includes(q))
    }
    if (stageTypeFilter !== 'all') {
      list = list.filter((s) => s.stageType === stageTypeFilter)
    }
    return list
  }, [selectedPipeline, searchQuery, stageTypeFilter])

  const totalStagePages = Math.max(1, Math.ceil(filteredStages.length / rowsPerPage))
  // Voronka yoki filtr almashganda ro'yxat qisqarsa, bo'sh sahifada qolib ketmaydi
  const currentStagePage = Math.min(stagePage, totalStagePages - 1)

  const paginatedStages = useMemo(() => {
    const start = currentStagePage * rowsPerPage
    return filteredStages.slice(start, start + rowsPerPage)
  }, [filteredStages, currentStagePage, rowsPerPage])

  const handleCreatePipeline = async () => {
    if (!newPipelineName.trim()) return
    setCreatingPipeline(true)
    setError(null)
    try {
      const { pipeline } = await api.request<{ pipeline?: { id: string } }>('/api/pipelines', {
        method: 'POST',
        body: JSON.stringify({
          name: newPipelineName.trim(),
          orgUnitId: newPipelineOrgUnitId || null,
          entityType: newPipelineEntityType,
        }),
      })
      setNewPipelineName('')
      setNewPipelineEntityType('deals')
      setNewPipelineOrgUnitId(orgUnits[0]?.id || '')
      await revalidate()
      // Aks holda hech narsa o'zgarmagandek ko'rinadi va keyingi "Yangi bosqich" eski voronkaga tushadi
      if (pipeline) setSelectedPipelineId(pipeline.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Voronkani qo'shib bo'lmadi")
    } finally {
      setCreatingPipeline(false)
    }
  }

  const getPipelineOrgUnitId = (pipeline: Pipeline) =>
    pipeline.orgUnitId ??
    (pipeline.departmentId ? '' : orgUnits.find((unit) => unit.type === 'ROOT')?.id ?? '')

  const handleRenamePipeline = async (id: string) => {
    const pipeline = pipelines.find((p) => p.id === id)
    const nextName = editPipelineName.trim()
    if (!pipeline || !nextName) return
    // Bo'lim faqat o'zgartirilganda yuboriladi: nomni tuzatish voronkani boshqa bo'limga o'tkazmasin
    const orgUnitChanged = editPipelineOrgUnitId && editPipelineOrgUnitId !== getPipelineOrgUnitId(pipeline)
    setRenamingPipelineId(id)
    setError(null)
    try {
      await api.request(`/api/pipelines/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: nextName, ...(orgUnitChanged ? { orgUnitId: editPipelineOrgUnitId } : {}) }),
      })
      setEditPipelineId(null)
      setEditPipelineName('')
      setEditPipelineOrgUnitId('')
      await revalidate()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Voronkani saqlab bo'lmadi")
    } finally {
      setRenamingPipelineId(null)
    }
  }

  const handleDeletePipeline = async (id: string) => {
    const pipeline = pipelines.find((p) => p.id === id)
    if (!pipeline) return
    // Server faqat voronkaning o'z bosqichidagi lidlarni sanaydi: umumiy statusdagilar har bir lid voronkasida ko'rinadi
    const hasOtherLeadPipeline = pipelines.some((p) => p.id !== id && p.entityType === 'leads')
    const consequence =
      pipeline.entityType === 'leads'
        ? `Unda faol bitim yoki o'z bosqichlarida lid bo'lsa, o'chirib bo'lmaydi. Umumiy holatdagi lidlar (yangi, aloqa qilingan, bitimga o'tgan, keraksiz) bunga xalaqit bermaydi va ${hasOtherLeadPipeline ? 'boshqa lid voronkalarida qoladi' : "o'chib ketmaydi"}.`
        : "Unda faol bitim yoki lidlar bo'lsa, o'chirib bo'lmaydi."
    const confirmed = await confirmAsync({
      title: "Voronkani o'chirish",
      message: `"${pipeline.name}" voronkasini barcha bosqichlari bilan o'chirmoqchimisiz? ${consequence}`,
      confirmLabel: "O'chirish",
      cancelLabel: 'Bekor qilish',
      variant: 'destructive',
    })
    if (!confirmed) return
    setDeletingPipelineId(id)
    setError(null)
    try {
      await api.request(`/api/pipelines/${id}`, { method: 'DELETE' })
      if (selectedPipelineId === id) setSelectedPipelineId(pipelines.find((p) => p.id !== id)?.id ?? null)
      await revalidate()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Voronkani o'chirib bo'lmadi")
    } finally {
      setDeletingPipelineId(null)
    }
  }

  const handleCreateStage = async () => {
    const pipelineId = addStagePipelineId ?? selectedPipelineId
    if (!pipelineId || !addStageName.trim()) return
    if (addStageColor && !HEX_COLOR_PATTERN.test(addStageColor)) {
      toast.error(INVALID_COLOR_MESSAGE)
      return
    }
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
      // Bosqich boshqa voronkaga qo'shilgan bo'lsa, o'sha voronka ochiladi: aks holda u ko'rinmaydi
      setSelectedPipelineId(pipelineId)
    } catch (err) {
      // Ochiq oyna ortidagi sahifa xatosi ko'rinmaydi
      toast.error(err instanceof Error ? err.message : "Bosqichni qo'shib bo'lmadi")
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
    if (payload.color !== undefined && !HEX_COLOR_PATTERN.test(payload.color)) {
      toast.error(INVALID_COLOR_MESSAGE)
      return
    }
    setSavingStageId(editStage.id)
    setError(null)
    try {
      const response = await api.request<{ stage?: { updatedDealsCount?: number } }>(`/api/stages/${editStage.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      })
      const updatedDealsCount = response?.stage?.updatedDealsCount ?? 0
      if (updatedDealsCount > 0) {
        toast.success(`Bosqich saqlandi, undagi ${updatedDealsCount} ta bitimning holati ham o'zgardi`)
      }
      setEditStage(null)
      await revalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Bosqichni saqlab bo'lmadi")
    } finally {
      setSavingStageId(null)
    }
  }

  const handleDeleteStage = async (stageId: string) => {
    const stage = selectedPipeline?.stages.find((s) => s.id === stageId)
    if (!stage) return
    const consequence =
      selectedPipeline?.entityType === 'leads'
        ? "Undagi lidlar boshqa bosqichga ko'chiriladi."
        : "Agar unda bitimlar bo'lsa, o'chirib bo'lmaydi."
    const confirmed = await confirmAsync({
      title: "Bosqichni o'chirish",
      message: `"${stage.name}" bosqichini o'chirmoqchimisiz? ${consequence}`,
      confirmLabel: "O'chirish",
      cancelLabel: 'Bekor qilish',
      variant: 'destructive',
    })
    if (!confirmed) return
    setDeletingStageId(stageId)
    setError(null)
    try {
      const { movedLeadsCount = 0 } = await api.request<{ movedLeadsCount?: number }>(`/api/stages/${stageId}`, {
        method: 'DELETE',
      })
      if (movedLeadsCount > 0) {
        toast.success(`Bosqich o'chirildi, ${movedLeadsCount} ta lid boshqa bosqichga ko'chirildi`)
      }
      await revalidate()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Bosqichni o'chirib bo'lmadi")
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

  const editedPipeline = pipelines.find((pipeline) => pipeline.id === editPipelineId)
  useUnsavedChanges(
    Boolean(newPipelineName.trim()) ||
      (editedPipeline !== undefined &&
        (editPipelineName.trim() !== editedPipeline.name || editPipelineOrgUnitId !== getPipelineOrgUnitId(editedPipeline)))
  )

  const openEditPipeline = (p: Pipeline) => {
    setEditPipelineId(p.id)
    setEditPipelineName(p.name)
    setEditPipelineOrgUnitId(getPipelineOrgUnitId(p))
  }

  return {
    pipelines,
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
    stagePage: currentStagePage,
    setStagePage,
    filteredStages,
    paginatedStages,
    totalStagePages,
    newPipelineName,
    setNewPipelineName,
    newPipelineOrgUnitId,
    setNewPipelineOrgUnitId,
    newPipelineEntityType,
    setNewPipelineEntityType,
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
