'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { RefreshCw, Search } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import {
  CreateUniversityDialog,
  EditUniversityDialog,
  UniversitiesTable,
  useUniversities,
} from '@/components/universities'
import type { University, UniversityTableRow } from '@/components/universities'

function getUniversityCollections(university: University | null | undefined) {
  return {
    faculties: Array.isArray(university?.faculties) ? university.faculties : [],
    programs: Array.isArray(university?.programs) ? university.programs : [],
    customFields: Array.isArray(university?.customFields) ? university.customFields : [],
  }
}

function mergeEditingUniversity(current: University | null, next: University): University {
  const currentCollections = getUniversityCollections(current)
  const nextCollections = getUniversityCollections(next)

  return {
    ...current,
    ...next,
    faculties:
      nextCollections.faculties.length > 0 || currentCollections.faculties.length === 0
        ? nextCollections.faculties
        : currentCollections.faculties,
    programs:
      nextCollections.programs.length > 0 || currentCollections.programs.length === 0
        ? nextCollections.programs
        : currentCollections.programs,
    customFields:
      nextCollections.customFields.length > 0 || currentCollections.customFields.length === 0
        ? nextCollections.customFields
        : currentCollections.customFields,
  }
}

export default function UniversitiesPage() {
  const router = useRouter()
  const [search, setSearch] = useState('')
  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [editingUniversityId, setEditingUniversityId] = useState<string | null>(null)
  const [editingUniversity, setEditingUniversity] = useState<University | null>(null)
  const [loadingEditUniversity, setLoadingEditUniversity] = useState(false)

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

  const filteredUniversities: UniversityTableRow[] = useMemo(
    () =>
      universities.filter((university) =>
        university.name.toLowerCase().includes(search.toLowerCase())
      ),
    [search, universities]
  )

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
      setEditingUniversity((current) => mergeEditingUniversity(current, nextEditingUniversity))
    }
  }, [editingUniversityId, loadingEditUniversity, universities])

  const handleUniversityClick = useCallback(
    (universityId: string) => {
      if (!permissions.canViewApplications) {
        toast.error(
          "Talabalar ro'yxatini ko'rish uchun universities:view va applications:view huquqlari kerak"
        )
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
          <p className="text-muted-foreground">Hamkor universitetlar va dasturlar</p>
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
          <p className="text-muted-foreground">
            Hamkor universitetlar, dasturlar va universitetga tegishli maxsus maydonlarni boshqaring.
          </p>
          {!permissions.canViewApplications ? (
            <p className="text-sm text-muted-foreground">
              Eslatma: sizda `applications:view` huquqi yo&apos;q, shuning uchun talabalar/arizalar
              sahifasiga o&apos;tish cheklangan. Bu bo&apos;lim uchun `universities:view` va
              `applications:view` ikkalasi ham kerak.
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
            onCreateProgramDegree={handleCreateProgramDegree}
            onUpdateProgramDegree={handleUpdateProgramDegree}
            onDeleteProgramDegree={handleDeleteProgramDegree}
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

      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder="Universitet nomi bo'yicha qidirish..."
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="pl-10"
        />
      </div>

      <UniversitiesTable
        rows={filteredUniversities}
        onUniversityClick={handleUniversityClick}
        actions={
          permissions.canEdit || permissions.canDelete
            ? {
                onEdit: permissions.canEdit ? (university) => void handleEditUniversity(university) : undefined,
                onDelete: permissions.canDelete ? (id) => void handleDelete(id) : undefined,
              }
            : undefined
        }
      />

      {filteredUniversities.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border px-4 py-12 text-center text-muted-foreground">
          {search.trim()
            ? "Qidiruv bo'yicha universitet topilmadi"
            : "Hozircha universitetlar qo'shilmagan"}
        </div>
      ) : null}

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
        onCreateProgramDegree={handleCreateProgramDegree}
        onUpdateProgramDegree={handleUpdateProgramDegree}
        onDeleteProgramDegree={handleDeleteProgramDegree}
        onCreateProgramGroup={handleCreateProgramGroup}
        onUpdateProgramGroup={handleUpdateProgramGroup}
        onDeleteProgramGroup={handleDeleteProgramGroup}
      />
      {loadingEditUniversity && editingUniversityId ? (
        <div className="hidden" aria-hidden="true">
          Universitet ma&apos;lumotlari yuklanmoqda
        </div>
      ) : null}
    </div>
  )
}
