'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  closestCorners,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import {
  arrayMove,
  horizontalListSortingStrategy,
  SortableContext,
} from '@dnd-kit/sortable'
import { GitFork, Loader2, Plus, Search, Settings2 } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import type {
  ApplicationBoardResponse,
  ApplicationBoardColumn,
  ApplicationBoardItem,
} from './application-board-types'
import { ApplicationBoardColumn as BoardColumn } from './ApplicationBoardColumn'
import { CreateApplicationModal } from './CreateApplicationModal'
import { ApplicationDetailModal } from './ApplicationDetailModal'
import { WorkflowBoardEditDialog, type WorkflowBoardEditValue } from '@/components/kanban/WorkflowBoardEditDialog'
import {
  getWorkflowColumnId,
  SortableWorkflowKanbanColumn,
  workflowColumnSortableId,
} from '@/components/kanban/SortableWorkflowKanbanColumn'
import type { ApplicationStatus } from '@/lib/shared/prisma-enums'

export function ApplicationBoard() {
  const router = useRouter()
  const [columns, setColumns] = useState<ApplicationBoardColumn[]>([])
  const [pipelineName, setPipelineName] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedApplication, setSelectedApplication] = useState<ApplicationBoardItem | null>(null)
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false)
  const [createInitialStatus, setCreateInitialStatus] = useState<ApplicationStatus | null>(null)
  const [editingColumn, setEditingColumn] = useState<ApplicationBoardColumn | null>(null)
  const [collapsedStatuses, setCollapsedStatuses] = useState<Set<ApplicationBoardColumn['status']>>(new Set())
  const [loading, setLoading] = useState(true)
  const [savingApplicationId, setSavingApplicationId] = useState<string | null>(null)
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor)
  )

  const loadBoard = useCallback(async () => {
    setLoading(true)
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
    } catch (error) {
      const message = error instanceof Error ? error.message : "Hujjatlar sahifasini yuklab bo'lmadi"
      toast.error(message)
      setColumns([])
      setPipelineName(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadBoard()
  }, [loadBoard])

  const filteredColumns = useMemo(() => {
    if (!searchQuery.trim()) {
      return columns
    }

    const normalizedQuery = searchQuery.trim().toLocaleLowerCase('uz-UZ')
    return columns.map((column) => ({
      ...column,
      applications: column.applications.filter((application) => {
        const contactName = application.contact.name?.toLocaleLowerCase('uz-UZ') ?? ''
        const universityName = application.university.name.toLocaleLowerCase('uz-UZ')
        const programName = application.program.name.toLocaleLowerCase('uz-UZ')
        const contactPhone = application.contact.phone ?? ''

        return (
          contactName.includes(normalizedQuery) ||
          universityName.includes(normalizedQuery) ||
          programName.includes(normalizedQuery) ||
          contactPhone.includes(normalizedQuery)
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

        const body = (await response.json().catch(() => ({}))) as { error?: string }
        if (!response.ok) {
          throw new Error(body.error || "Ariza bosqichini o'zgartirib bo'lmadi")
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
                { ...movingApplication, status },
                ...nextApplications,
              ],
            }
          })
        })

        toast.success('Ariza bosqichi yangilandi')
      } catch (error) {
        const message = error instanceof Error ? error.message : "Ariza bosqichini o'zgartirib bo'lmadi"
        toast.error(message)
        await loadBoard()
      } finally {
        setSavingApplicationId(null)
      }
    },
    [loadBoard]
  )

  const columnStatuses = useMemo(
    () => new Set<ApplicationBoardColumn['status']>(columns.map((column) => column.status)),
    [columns]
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
      const activeColumnId = getWorkflowColumnId(String(event.active.id))
      const overColumnId = event.over ? getWorkflowColumnId(String(event.over.id)) : null

      if (activeColumnId && overColumnId) {
        if (activeColumnId !== overColumnId) {
          setColumns((current) => {
            const activeIndex = current.findIndex((column) => column.status === activeColumnId)
            const overIndex = current.findIndex((column) => column.status === overColumnId)
            if (activeIndex < 0 || overIndex < 0) return current
            return arrayMove(current, activeIndex, overIndex)
          })
        }
        return
      }

      const overId = event.over?.id
      if (typeof event.active.id !== 'string' || typeof overId !== 'string') {
        return
      }

      const nextStatus = overId as ApplicationBoardColumn['status']
      if (!columnStatuses.has(nextStatus)) {
        return
      }

      const currentApplication = columns
        .flatMap((column) => column.applications)
        .find((application) => application.id === event.active.id)
      if (!currentApplication || currentApplication.status === nextStatus) {
        return
      }

      await handleMove(event.active.id, nextStatus)
    },
    [columnStatuses, columns, handleMove]
  )

  const handleSaveColumnEdit = useCallback((value: WorkflowBoardEditValue) => {
    if (!editingColumn) return

    setColumns((current) => {
      const currentIndex = current.findIndex((column) => column.status === editingColumn.status)
      if (currentIndex < 0) return current

      const updatedColumns = current.map((column) =>
        column.status === editingColumn.status
          ? { ...column, color: value.color, title: value.title }
          : column
      )

      const targetIndex = Math.max(0, Math.min(value.order, updatedColumns.length - 1))
      return arrayMove(updatedColumns, currentIndex, targetIndex)
    })
    setEditingColumn(null)
  }, [editingColumn])

  if (loading) {
    return (
      <div className="flex min-h-[420px] items-center justify-center">
        <div className="flex items-center gap-2 text-sm text-neutral-500 dark:text-neutral-400">
          <Loader2 className="h-4 w-4 animate-spin" />
          Hujjatlar varonkasi yuklanmoqda...
        </div>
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
                {pipelineName ? `${pipelineName} varonkasi` : "Arizalar bosqichlarda ko'rsatiladi."}
              </CardDescription>
            </div>
            <div className="inline-flex h-8 items-center gap-2 rounded-full border border-neutral-200/70 bg-neutral-50/70 px-2.5 text-xs text-neutral-500 shadow-sm backdrop-blur dark:border-neutral-800 dark:bg-neutral-900/70 dark:text-neutral-400">
              <GitFork className="h-4 w-4" />
              <span>{columns.length} ta bosqich</span>
            </div>
            <div className="relative ml-auto w-full max-w-[420px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500 dark:text-neutral-400" />
              <Input
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Talaba, telefon, universitet yoki dastur bo'yicha qidirish"
                className="h-8 rounded-xl border-neutral-200/70 bg-neutral-50/75 pl-9 text-sm shadow-none dark:border-neutral-800 dark:bg-neutral-950/70"
              />
            </div>
            <Button
              size="sm"
              className="h-8 rounded-xl bg-orange-500 px-3 text-sm font-semibold text-neutral-950 shadow-none hover:bg-orange-400"
              onClick={() => handleCreateApplication(null)}
            >
              <Plus className="mr-2 h-4 w-4" />
              Yangi ariza
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-8 rounded-xl"
              onClick={() => router.push('/settings?tab=pipelines')}
            >
              <Settings2 className="mr-2 h-4 w-4" />
              Bosqichlar
            </Button>
          </div>
        </CardHeader>
      </Card>

      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragEnd={(event) => void handleDragEnd(event)}
      >
        <div className="overflow-x-auto rounded-2xl border border-border/70 bg-neutral-50/20 dark:bg-neutral-950/20 p-4 backdrop-blur-xl">
          <div className="flex min-h-[calc(100vh-16rem)] min-w-max gap-4 pb-2">
            <SortableContext
              items={filteredColumns.map((column) => workflowColumnSortableId(column.status))}
              strategy={horizontalListSortingStrategy}
            >
              {filteredColumns.map((column) => (
                <SortableWorkflowKanbanColumn key={column.status} id={column.status}>
                  {(dragHandleProps) => (
                    <BoardColumn
                      column={column}
                      collapsed={collapsedStatuses.has(column.status)}
                      dragHandleProps={dragHandleProps}
                      onApplicationClick={setSelectedApplication}
                      onEditColumn={setEditingColumn}
                      savingApplicationId={savingApplicationId}
                      onAddApplication={handleCreateApplication}
                      onToggleCollapsed={toggleCollapsedStatus}
                    />
                  )}
                </SortableWorkflowKanbanColumn>
              ))}
            </SortableContext>
          </div>
        </div>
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
          application={selectedApplication}
          onClose={() => setSelectedApplication(null)}
          onUpdated={loadBoard}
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
          onCreated={loadBoard}
          statusOptions={statusOptions}
        />
      ) : null}
      <WorkflowBoardEditDialog
        open={Boolean(editingColumn)}
        initialTitle={editingColumn?.title ?? ''}
        initialColor={editingColumn?.color ?? '#FF7A3F'}
        initialOrder={editingColumn ? columns.findIndex((column) => column.status === editingColumn.status) : 0}
        onOpenChange={(open) => {
          if (!open) setEditingColumn(null)
        }}
        onSave={handleSaveColumnEdit}
      />
    </div>
  )
}
