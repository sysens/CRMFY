'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
} from '@dnd-kit/core'
import { GitFork, Loader2, Plus, Search, Settings2 } from 'lucide-react'
import { useRouter, useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import useSWR from 'swr'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { resolveErrorToastMessage } from '@/lib/client/error-handling'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import type {
  ApplicationBoardResponse,
  ApplicationBoardColumn,
  ApplicationBoardItem,
} from './application-board-types'
import { ApplicationCard } from './ApplicationBoardCard'
import { ApplicationBoardColumn as BoardColumn } from './ApplicationBoardColumn'
import { CreateApplicationModal } from './CreateApplicationModal'
import { ApplicationDetailModal } from './ApplicationDetailModal'
import { WorkflowBoardEditDialog, type WorkflowBoardEditValue } from '@/components/kanban/WorkflowBoardEditDialog'
import { WorkflowDragOverlay } from '@/components/kanban/WorkflowDragOverlay'
import {
  getWorkflowColumnId,
  workflowAutoScroll,
  workflowCardCollisionDetection,
  workflowColumnKeyboardCoordinates,
} from '@/components/kanban/SortableWorkflowKanbanColumn'
import { toSearchText } from '@/lib/shared/apostrophes'
import { phoneSearchDigits } from '@/lib/shared/phone'
import type { ApplicationStatus } from '@/lib/shared/prisma-enums'

const DRAG_INSTRUCTIONS = {
  draggable:
    "Kartani ko'tarish uchun probel tugmasini bosing. Chap va o'ng strelkalar uni qo'shni bosqichga o'tkazadi. Qo'yish uchun yana probelni, bekor qilish uchun Escape'ni bosing.",
}

/** Ekran o'quvchisi uchun: dnd-kit matni inglizcha va ichki ID'larni o'qiydi */
function buildDragAnnouncements(columns: ApplicationBoardColumn[]): Announcements {
  const cardName = (id: string | number) =>
    columns.flatMap((column) => column.applications).find((application) => application.id === id)?.contact.name || 'Nomsiz mijoz'
  const columnTitle = (id: string | number | undefined) =>
    columns.find((column) => column.status === getWorkflowColumnId(String(id)))?.title

  return {
    onDragStart: ({ active }) => `${cardName(active.id)} arizasi ko'tarildi.`,
    onDragOver: ({ active, over }) => {
      const title = columnTitle(over?.id)
      return title && `${cardName(active.id)} arizasi "${title}" bosqichi ustida.`
    },
    onDragEnd: ({ active, over }) => {
      const title = columnTitle(over?.id)
      return title
        ? `${cardName(active.id)} arizasi "${title}" bosqichiga qo'yildi.`
        : `${cardName(active.id)} arizasi o'z joyida qoldi.`
    },
    onDragCancel: ({ active }) => `Ko'chirish bekor qilindi. ${cardName(active.id)} arizasi o'z joyida qoldi.`,
  }
}

export function ApplicationBoard() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const urlApplicationId = searchParams?.get('id') ?? null
  const [columns, setColumns] = useState<ApplicationBoardColumn[]>([])
  const [pipelineName, setPipelineName] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedApplicationId, setSelectedApplicationId] = useState<string | null>(null)
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false)
  const [createInitialStatus, setCreateInitialStatus] = useState<ApplicationStatus | null>(null)
  const [editingColumn, setEditingColumn] = useState<ApplicationBoardColumn | null>(null)
  const [isSavingColumn, setIsSavingColumn] = useState(false)
  const [collapsedStatuses, setCollapsedStatuses] = useState<Set<ApplicationBoardColumn['status']>>(new Set())
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [savingApplicationId, setSavingApplicationId] = useState<string | null>(null)
  const [draggedApplicationId, setDraggedApplicationId] = useState<string | null>(null)
  const boardLoadedRef = useRef(false)
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // Telefonda barmoq surilsa doska aylanadi, karta bosib turilgandan keyingina ko'tariladi
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: workflowColumnKeyboardCoordinates })
  )
  const accessibility = useMemo(
    () => ({ announcements: buildDragAnnouncements(columns), screenReaderInstructions: DRAG_INSTRUCTIONS }),
    [columns]
  )

  const { data: permissionData } = useSWR<{ permissions?: Record<string, Record<string, boolean>> }>(
    '/api/me/permissions',
    // Kesh menyu bilan umumiy: xatoni bo'sh huquqlar deb yozish butun menyuni yashirardi
    (url: string) => fetch(url, { credentials: 'include', cache: 'no-store' }).then((res) => (res.ok ? res.json() : Promise.reject(new Error('Not ok')))),
    { revalidateOnFocus: false }
  )
  const permissions = permissionData?.permissions
  const canCreate = !!permissions?.applications?.create
  const canEdit = !!permissions?.applications?.edit
  const canDelete = !!permissions?.applications?.delete
  const canEditStages = !!(permissions?.deal_stages?.edit || permissions?.stages?.edit)

  // Fonda yangilashda (silent) doska va ochiq ariza oynasi ekranda qoladi, kiritilgan matn yo'qolmaydi
  const loadBoard = useCallback(async ({ silent = false }: { silent?: boolean } = {}) => {
    if (!silent) setLoading(true)
    try {
      const response = await fetch('/api/applications/board', {
        credentials: 'include',
        cache: 'no-store',
      })
      const body = (await response.json().catch(() => ({}))) as
        | ({ error?: string } & Partial<ApplicationBoardResponse>)
        | { error?: string }

      if (!response.ok) {
        throw new Error(typeof body.error === 'string' ? body.error : "Hujjatlar sahifasini yuklab bo'lmadi")
      }

      const data = body as ApplicationBoardResponse
      setColumns(data.columns ?? [])
      setPipelineName(data.pipeline?.name ?? null)
      setLoadFailed(false)
      return data.columns ?? []
    } catch (error) {
      toast.error(resolveErrorToastMessage(error, "Hujjatlar sahifasini yuklab bo'lmadi"))
      if (!silent) setLoadFailed(true)
      return null
    } finally {
      setLoading(false)
    }
  }, [])
  const refreshBoard = useCallback(async () => { await loadBoard({ silent: true }) }, [loadBoard])

  useEffect(() => {
    if (boardLoadedRef.current && !urlApplicationId) return

    // Bildirishnoma havolasi: avval doska yangilanadi, aks holda oyna eski izoh bilan ochiladi
    void loadBoard({ silent: boardLoadedRef.current }).then((loadedColumns) => {
      if (!loadedColumns) return
      boardLoadedRef.current = true
      if (!urlApplicationId) return
      if (loadedColumns.some((column) => column.applications.some((application) => application.id === urlApplicationId))) {
        setSelectedApplicationId(urlApplicationId)
      } else {
        toast.error("Ariza topilmadi. U o'chirilgan bo'lishi mumkin")
      }
    })
  }, [loadBoard, urlApplicationId, loadAttempt])

  const selectedApplication = useMemo<ApplicationBoardItem | null>(
    () =>
      columns
        .flatMap((column) => column.applications)
        .find((application) => application.id === selectedApplicationId) ?? null,
    [columns, selectedApplicationId]
  )

  const draggedApplication = draggedApplicationId
    ? columns.flatMap((column) => column.applications).find((application) => application.id === draggedApplicationId)
    : null

  const handleCloseDetail = () => {
    setSelectedApplicationId(null)
    if (urlApplicationId) {
      const params = new URLSearchParams(searchParams?.toString() ?? '')
      params.delete('id')
      router.replace(`/applications${params.toString() ? `?${params.toString()}` : ''}`)
    }
  }

  const filteredColumns = useMemo(() => {
    if (!searchQuery.trim()) {
      return columns
    }

    const normalizedQuery = toSearchText(searchQuery.trim())
    const phoneDigits = phoneSearchDigits(searchQuery)
    return columns.map((column) => ({
      ...column,
      applications: column.applications.filter((application) => {
        const contactName = toSearchText(application.contact.name ?? '')
        const universityName = toSearchText(application.university.name)
        const programName = toSearchText(application.program.name)
        const contactPhone = application.contact.phone?.replace(/\D/g, '') ?? ''

        return (
          contactName.includes(normalizedQuery) ||
          universityName.includes(normalizedQuery) ||
          programName.includes(normalizedQuery) ||
          (phoneDigits !== null && contactPhone.includes(phoneDigits))
        )
      }),
    }))
  }, [columns, searchQuery])

  const handleMove = useCallback(
    async (applicationId: string, status: ApplicationBoardColumn['status']) => {
      setSavingApplicationId(applicationId)
      try {
        const response = await fetchWithCsrf(`/api/applications/${applicationId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status }),
        })

        const body = (await response.json().catch(() => ({}))) as {
          application?: Pick<ApplicationBoardItem, 'acceptedAt' | 'statusChangedAt' | 'submittedAt'>
          error?: string
        }
        if (!response.ok) {
          throw new Error(body.error || "Ariza bosqichini o'zgartirib bo'lmadi")
        }
        // Bosqich bilan birga server sanalarni ham o'zgartiradi
        const dates = body.application && {
          acceptedAt: body.application.acceptedAt,
          statusChangedAt: body.application.statusChangedAt,
          submittedAt: body.application.submittedAt,
        }

        setColumns((currentColumns) => {
          const movingApplication =
            currentColumns
              .flatMap((column) => column.applications)
              .find((application) => application.id === applicationId) ?? null

          if (!movingApplication || movingApplication.status === status) {
            return currentColumns
          }

          return currentColumns.map((column) => {
            const nextApplications = column.applications.filter(
              (application) => application.id !== applicationId
            )

            if (column.status !== status) {
              return {
                ...column,
                applications: nextApplications,
              }
            }

            return {
              ...column,
              applications: [
                { ...movingApplication, ...dates, status },
                ...nextApplications,
              ],
            }
          })
        })

        toast.success('Ariza bosqichi yangilandi')
      } catch (error) {
        const message = error instanceof Error ? error.message : "Ariza bosqichini o'zgartirib bo'lmadi"
        toast.error(message)
        await refreshBoard()
      } finally {
        setSavingApplicationId(null)
      }
    },
    [refreshBoard]
  )

  const statusOptions = useMemo(
    () =>
      columns.map((column) => ({
        color: column.color,
        status: column.status,
        title: column.title,
      })),
    [columns]
  )
  const toggleCollapsedStatus = useCallback((status: ApplicationBoardColumn['status']) => {
    setCollapsedStatuses((current) => {
      const next = new Set(current)
      if (next.has(status)) {
        next.delete(status)
      } else {
        next.add(status)
      }
      return next
    })
  }, [])

  const handleCreateApplication = useCallback((status?: ApplicationStatus | null) => {
    setCreateInitialStatus(status ?? null)
    setIsCreateModalOpen(true)
  }, [])

  const handleDragEnd = useCallback(
    async (event: DragEndEvent) => {
      const overColumnId = event.over ? getWorkflowColumnId(String(event.over.id)) : null
      const targetColumn = columns.find((column) => column.status === overColumnId)
      const currentApplication = columns
        .flatMap((column) => column.applications)
        .find((application) => application.id === event.active.id)
      if (!targetColumn || !currentApplication || currentApplication.status === targetColumn.status) {
        return
      }

      await handleMove(currentApplication.id, targetColumn.status)
    },
    [columns, handleMove]
  )

  const handleSaveColumnEdit = async (value: WorkflowBoardEditValue) => {
    if (!editingColumn?.pipelineStageId) return

    setIsSavingColumn(true)
    try {
      const response = await fetchWithCsrf(`/api/stages/${editingColumn.pipelineStageId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ color: value.color, name: value.title }),
      })
      const body = (await response.json().catch(() => ({}))) as { error?: string }
      if (!response.ok) {
        throw new Error(body.error || "Doskani saqlab bo'lmadi")
      }

      setEditingColumn(null)
      await refreshBoard()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Doskani saqlab bo'lmadi")
    } finally {
      setIsSavingColumn(false)
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-105 items-center justify-center">
        <div className="flex items-center gap-2 text-sm text-neutral-500 dark:text-neutral-400">
          <Loader2 className="h-4 w-4 animate-spin" />
          Hujjatlar voronkasi yuklanmoqda...
        </div>
      </div>
    )
  }

  if (loadFailed) {
    return (
      <div role="alert" className="flex min-h-105 flex-col items-center justify-center gap-3 text-sm text-neutral-500 dark:text-neutral-400">
        Hujjatlar sahifasini yuklab bo&apos;lmadi
        <Button variant="outline" size="sm" onClick={() => setLoadAttempt((attempt) => attempt + 1)}>
          Qayta urinish
        </Button>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <Card className="rounded-2xl border-border/70 bg-neutral-50/60 shadow-sm backdrop-blur-xl dark:bg-neutral-900/60 py-2">
        <CardHeader className="gap-2 px-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-44">
              <CardTitle className="text-base">Hujjatlar bo&apos;limi</CardTitle>
              <CardDescription className="line-clamp-1 text-xs">
                {pipelineName || "Arizalar bosqichlarda ko'rsatiladi."}
              </CardDescription>
            </div>
            <div className="inline-flex h-8 items-center gap-2 rounded-full border border-neutral-200/70 bg-neutral-50/70 px-2.5 text-xs text-neutral-500 shadow-sm backdrop-blur dark:border-neutral-800 dark:bg-neutral-900/70 dark:text-neutral-400">
              <GitFork className="h-4 w-4" />
              <span>{columns.length} ta bosqich</span>
            </div>
            <div className="relative ml-auto w-full min-w-60 max-w-105 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500 dark:text-neutral-400" />
              <Input
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Talaba, telefon, universitet yoki dastur bo'yicha qidirish"
                className="h-8 rounded-xl border-neutral-200/70 bg-neutral-50/75 pl-9 text-sm shadow-none dark:border-neutral-800 dark:bg-neutral-950/70"
              />
            </div>
            {canCreate ? (
              <Button
                size="sm"
                className="h-8 rounded-xl px-3 text-sm font-semibold shadow-none"
                onClick={() => handleCreateApplication(null)}
              >
                <Plus className="mr-2 h-4 w-4" />
                Yangi ariza
              </Button>
            ) : null}
            {permissions?.pipelines?.view ? (
              <Button
                variant="outline"
                size="sm"
                className="h-8 rounded-xl"
                onClick={() => router.push('/settings?tab=pipelines')}
              >
                <Settings2 className="mr-2 h-4 w-4" />
                Bosqichlar
              </Button>
            ) : null}
          </div>
        </CardHeader>
      </Card>

      <DndContext
        accessibility={accessibility}
        sensors={sensors}
        collisionDetection={workflowCardCollisionDetection}
        autoScroll={workflowAutoScroll}
        onDragStart={(event) => setDraggedApplicationId(String(event.active.id))}
        onDragCancel={() => setDraggedApplicationId(null)}
        onDragEnd={(event) => {
          setDraggedApplicationId(null)
          void handleDragEnd(event)
        }}
      >
        <div className="overflow-x-auto rounded-2xl border border-border/70 bg-neutral-50/20 dark:bg-neutral-950/20 p-4 backdrop-blur-xl">
          <div className="flex min-h-[calc(100vh-16rem)] min-w-max gap-4 pb-2">
            {filteredColumns.map((column) => (
              <BoardColumn
                key={column.status}
                canDragApplications={canEdit}
                column={column}
                collapsed={collapsedStatuses.has(column.status)}
                onApplicationClick={(application) => setSelectedApplicationId(application.id)}
                onEditColumn={canEditStages && column.pipelineStageId ? setEditingColumn : undefined}
                savingApplicationId={savingApplicationId}
                onAddApplication={canCreate ? handleCreateApplication : undefined}
                onToggleCollapsed={toggleCollapsedStatus}
              />
            ))}
          </div>
        </div>
        {/* Karta server javobidan keyin ko'chadi: qaytish animatsiyasi "ko'chmadi" degan taassurot beradi */}
        <WorkflowDragOverlay dropAnimation={null}>
          {draggedApplication ? <ApplicationCard application={draggedApplication} /> : null}
        </WorkflowDragOverlay>
      </DndContext>

      {columns.length === 0 ? (
        <Card className="border-border/70 bg-neutral-50/85 dark:bg-neutral-900/65 shadow-none">
          <CardContent className="py-10 text-center text-sm text-neutral-500 dark:text-neutral-400">
            Hujjatlar bo&apos;limi uchun bosqichlar topilmadi.
          </CardContent>
        </Card>
      ) : null}
      {selectedApplication ? (
        <ApplicationDetailModal
          key={selectedApplication.id}
          application={selectedApplication}
          canDelete={canDelete}
          canEdit={canEdit}
          onClose={handleCloseDetail}
          onUpdated={refreshBoard}
          statusOptions={statusOptions}
        />
      ) : null}
      {isCreateModalOpen ? (
        <CreateApplicationModal
          initialStatus={createInitialStatus}
          onClose={() => {
            setIsCreateModalOpen(false)
            setCreateInitialStatus(null)
          }}
          onCreated={refreshBoard}
          statusOptions={statusOptions}
        />
      ) : null}
      <WorkflowBoardEditDialog
        open={Boolean(editingColumn)}
        initialTitle={editingColumn?.title ?? ''}
        initialColor={editingColumn?.color ?? '#FF7A3F'}
        isSaving={isSavingColumn}
        onOpenChange={(open) => {
          if (!open) setEditingColumn(null)
        }}
        onSave={handleSaveColumnEdit}
      />
    </div>
  )
}
