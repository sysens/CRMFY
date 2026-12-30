'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { RefreshCw } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  CreateUniversityDialog,
  EditUniversityDialog,
  UniversitiesFilterPanel,
  UniversityPdfPreviewDialog,
  UniversitiesTable,
  useUniversities,
} from '@/components/universities'
import {
  buildFeeBounds,
  buildInitialUniversityFilters,
  buildUniversityFilterOptions,
  resolveUniversityFilters,
  syncTuitionRange,
} from '@/components/universities/university-filter-utils'
import {
  buildUniversityDirectoryRows,
  getDirectoryResultLabel,
  UNIVERSITY_DIRECTORY_MODE_OPTIONS,
  type UniversityDirectoryMode,
} from '@/components/universities/university-directory-utils'
import type { University, UniversityFilters, UniversityPdfPreviewTarget, UniversityTableRow } from '@/components/universities'

export default function UniversitiesPage() {
  const router = useRouter()
  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [editingUniversityId, setEditingUniversityId] = useState<string | null>(null)
  const [editingUniversity, setEditingUniversity] = useState<University | null>(null)
  const [previewUniversity, setPreviewUniversity] = useState<UniversityPdfPreviewTarget | null>(null)
  const [directoryMode, setDirectoryMode] = useState<UniversityDirectoryMode>('universities')
  const [loadingEditUniversity, setLoadingEditUniversity] = useState(false)
  const [selectedFilters, setFilters] = useState<UniversityFilters>(() =>
    buildInitialUniversityFilters([0, 100000])
  )

  const {
    universities,
    programDegrees,
    customFieldDefinitions,
    permissions,
    loading,
    refreshing,
    error,
    refresh,
    refreshUniversityById,
    handleCreate,
    handleUpdate,
    handleDelete,
    handleAddFaculty,
    handleUpdateFaculty,
    handleDeleteFaculty,
    handleCreateProgramDegree,
    handleUpdateProgramDegree,
    handleDeleteProgramDegree,
    handleCreateProgramGroup,
    handleUpdateProgramGroup,
    handleDeleteProgramGroup,
  } = useUniversities()

  const filters = useMemo(
    () => resolveUniversityFilters(universities, selectedFilters),
    [selectedFilters, universities]
  )

  const feeBounds = useMemo(
    () => buildFeeBounds(universities, filters.currency),
    [filters.currency, universities]
  )

  const previousFeeRef = useRef({ currency: filters.currency, bounds: filters.tuitionRange })

  useEffect(() => {
    const previous = previousFeeRef.current
    previousFeeRef.current = { currency: filters.currency, bounds: feeBounds }
    setFilters((current) => ({
      ...current,
      // Boshqa valyutada tanlangan oraliq yangi valyutada ma'nosiz
      tuitionRange:
        previous.currency === filters.currency
          ? syncTuitionRange(current.tuitionRange, previous.bounds, feeBounds)
          : feeBounds,
    }))
  }, [feeBounds, filters.currency])

  const directoryRows = useMemo(
    () => buildUniversityDirectoryRows(universities, filters, feeBounds, directoryMode),
    [directoryMode, feeBounds, filters, universities]
  )

  const filterOptions = useMemo(
    () => buildUniversityFilterOptions(universities, filters, feeBounds),
    [feeBounds, filters, universities]
  )

  const resetFilters = useCallback(() => {
    setFilters(buildInitialUniversityFilters(feeBounds))
  }, [feeBounds])

  useEffect(() => {
    if (!editingUniversityId) {
      return
    }

    if (loadingEditUniversity) {
      return
    }

    const nextEditingUniversity =
      universities.find((university) => university.id === editingUniversityId) ?? null

    if (nextEditingUniversity) {
      setEditingUniversity(nextEditingUniversity)
    }
  }, [editingUniversityId, loadingEditUniversity, universities])

  const handleUniversityClick = useCallback(
    (universityId: string) => {
      if (!permissions.canViewApplications) {
        toast.error("Talabalar ro'yxatini ko'rish uchun arizalarni ko'rish huquqi kerak")
        return
      }
      router.push(`/university/${universityId}/students`)
    },
    [permissions.canViewApplications, router]
  )

  const handleEditUniversity = useCallback(
    async (row: UniversityTableRow) => {
      setEditingUniversityId(row.id)
      setLoadingEditUniversity(true)
      try {
        const university = await refreshUniversityById(row.id)
        setEditingUniversity(university)
      } catch {
        toast.error("Universitet ma'lumotlarini yuklab bo'lmadi")
        setEditingUniversityId(null)
        setEditingUniversity(null)
      } finally {
        setLoadingEditUniversity(false)
      }
    },
    [refreshUniversityById]
  )

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div className="space-y-2">
            <Skeleton className="h-8 w-52" />
            <Skeleton className="h-4 w-72" />
          </div>
          <Skeleton className="h-10 w-44" />
        </div>
        <Skeleton className="h-10 w-full" />
        <div className="space-y-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <Skeleton key={index} className="h-12 w-full" />
          ))}
        </div>
      </div>
    )
  }

  if (!permissions.canView) {
    return (
      <div className="space-y-4">
        <div>
          <h1 className="text-2xl font-bold">Universitetlar</h1>
          <p className="text-neutral-500 dark:text-neutral-400">Hamkor universitetlar va dasturlar</p>
        </div>
        <div className="rounded-lg border border-destructive/20 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error ?? "Bu bo'limga kirish huquqingiz yo'q."}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="space-y-2">
          <h1 className="text-2xl font-bold">Universitetlar</h1>
          <p className="text-neutral-500 dark:text-neutral-400">
            Hamkor universitetlar, dasturlar va universitetga tegishli maxsus maydonlarni boshqaring.
          </p>
          {!permissions.canViewApplications ? (
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              Eslatma: sizda arizalarni ko&apos;rish huquqi yo&apos;q, shuning uchun universitet
              talabalari ro&apos;yxati ochilmaydi.
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => void refresh()} disabled={refreshing}>
            <RefreshCw className={`mr-2 h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            Yangilash
          </Button>
          <CreateUniversityDialog
            open={isCreateOpen}
            canCreate={permissions.canCreate}
            degreeOptions={programDegrees}
            customFieldDefinitions={customFieldDefinitions}
            onCreateProgramDegree={permissions.canEdit ? handleCreateProgramDegree : undefined}
            onUpdateProgramDegree={permissions.canEdit ? handleUpdateProgramDegree : undefined}
            onDeleteProgramDegree={permissions.canDelete ? handleDeleteProgramDegree : undefined}
            onOpenChange={setIsCreateOpen}
            onSubmit={handleCreate}
          />
        </div>
      </div>

      {error ? (
        <div className="rounded-lg border border-destructive/20 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[320px_minmax(0,1fr)] pr-5">
        <UniversitiesFilterPanel
          filters={filters}
          options={filterOptions}
          resultLabel={getDirectoryResultLabel(directoryMode, directoryRows.length)}
          onChange={setFilters}
          onReset={resetFilters}
        />

        <div className="min-w-0 space-y-4">
          <Tabs value={directoryMode} onValueChange={(value) => setDirectoryMode(value as UniversityDirectoryMode)}>
            <TabsList className="h-auto flex-wrap justify-start">
              {UNIVERSITY_DIRECTORY_MODE_OPTIONS.map((option) => (
                <TabsTrigger key={option.value} value={option.value}>
                  {option.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>

          <UniversitiesTable
            rows={directoryRows}
            mode={directoryMode}
            onUniversityClick={handleUniversityClick}
            onPreviewPdf={setPreviewUniversity}
            actions={
              permissions.canEdit || permissions.canDelete
                ? {
                    onEdit: permissions.canEdit ? (university) => void handleEditUniversity(university) : undefined,
                    onDelete: permissions.canDelete ? (id) => void handleDelete(id) : undefined,
                  }
                : undefined
            }
          />

          {directoryRows.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border px-4 py-12 text-center text-neutral-500 dark:text-neutral-400">
              {filters.search.trim()
                ? "Qidiruv bo'yicha ma'lumot topilmadi"
                : "Tanlangan filterlar bo'yicha ma'lumot topilmadi"}
            </div>
          ) : null}
        </div>
      </div>

      <EditUniversityDialog
        university={editingUniversity}
        canEdit={permissions.canEdit}
        canDelete={permissions.canDelete}
        degreeOptions={programDegrees}
        customFieldDefinitions={customFieldDefinitions}
        onOpenChange={(open) => {
          if (!open) {
            setEditingUniversityId(null)
            setEditingUniversity(null)
            setLoadingEditUniversity(false)
          }
        }}
        onSubmit={handleUpdate}
        onAddFaculty={handleAddFaculty}
        onUpdateFaculty={handleUpdateFaculty}
        onDeleteFaculty={handleDeleteFaculty}
        onCreateProgramDegree={permissions.canEdit ? handleCreateProgramDegree : undefined}
        onUpdateProgramDegree={permissions.canEdit ? handleUpdateProgramDegree : undefined}
        onDeleteProgramDegree={permissions.canDelete ? handleDeleteProgramDegree : undefined}
        onCreateProgramGroup={handleCreateProgramGroup}
        onUpdateProgramGroup={handleUpdateProgramGroup}
        onDeleteProgramGroup={handleDeleteProgramGroup}
      />
      <UniversityPdfPreviewDialog
        university={previewUniversity}
        onOpenChange={(open) => {
          if (!open) {
            setPreviewUniversity(null)
          }
        }}
      />
      {loadingEditUniversity && editingUniversityId ? (
        <div className="hidden" aria-hidden="true">
          Universitet ma&apos;lumotlari yuklanmoqda
        </div>
      ) : null}
    </div>
  )
}
