'use client'

import { useState, useCallback, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { Search } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import {
  CreateUniversityDialog,
  EditUniversityDialog,
  useUniversities,
  UniversitiesTable,
} from '@/components/universities'
import type { University } from '@/components/universities'
import type { UniversityTableRow } from '@/components/universities'

export default function UniversitiesPage() {
  const router = useRouter()
  const [search, setSearch] = useState('')
  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [editingUniversity, setEditingUniversity] = useState<University | null>(null)

  const {
    universities,
    loading,
    handleCreateWithDetails,
    handleUpdate,
    handleDelete,
    handleAddFaculty,
    handleUpdateFaculty,
    handleDeleteFaculty,
    handleAddProgram,
    handleUpdateProgram,
    handleDeleteProgram,
  } = useUniversities()

  useEffect(() => {
    if (editingUniversity && universities.length > 0) {
      const fresh = universities.find((u) => u.id === editingUniversity.id)
      if (fresh) setEditingUniversity(fresh)
    }
  }, [universities, editingUniversity?.id])

  const filteredUniversities: UniversityTableRow[] = universities.filter((u) =>
    u.name.toLowerCase().includes(search.toLowerCase())
  )

  const handleUniversityClick = useCallback(
    (universityId: string) => {
      router.push(`/settings/universities/${universityId}/students`)
    },
    [router]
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

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Universitetlar</h1>
          <p className="text-muted-foreground">Hamkor universitetlar va dasturlar</p>
        </div>
        <CreateUniversityDialog
          open={isCreateOpen}
          onOpenChange={setIsCreateOpen}
          onSubmit={handleCreateWithDetails}
        />
      </div>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input
          placeholder="Qidirish..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-10"
        />
      </div>

      <UniversitiesTable
        rows={filteredUniversities}
        onUniversityClick={handleUniversityClick}
        actions={{
          onEdit: setEditingUniversity,
          onDelete: handleDelete,
        }}
      />

      {filteredUniversities.length === 0 && (
        <div className="text-center py-12 text-muted-foreground">
          Universitetlar topilmadi
        </div>
      )}

      <EditUniversityDialog
        university={editingUniversity}
        onOpenChange={(open) => !open && setEditingUniversity(null)}
        onSubmit={handleUpdate}
        onAddFaculty={handleAddFaculty}
        onUpdateFaculty={handleUpdateFaculty}
        onDeleteFaculty={handleDeleteFaculty}
        onAddProgram={handleAddProgram}
        onUpdateProgram={handleUpdateProgram}
        onDeleteProgram={handleDeleteProgram}
      />
    </div>
  )
}
