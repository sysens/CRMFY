'use client'

import { useState } from 'react'
import { Loader2, Plus, Trash2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

import type { ProgramDegreeOption } from './types'

interface ProgramDegreesManagerProps {
  degrees: ProgramDegreeOption[]
  canEdit: boolean
  canDelete: boolean
  onCreate: (name: string) => Promise<boolean>
  onUpdate: (id: string, name: string) => Promise<boolean>
  onDelete: (id: string) => Promise<boolean>
}

export function ProgramDegreesManager({
  degrees,
  canEdit,
  canDelete,
  onCreate,
  onUpdate,
  onDelete,
}: ProgramDegreesManagerProps) {
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [newDegreeName, setNewDegreeName] = useState('')
  const [creating, setCreating] = useState(false)
  const [savingId, setSavingId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const handleCreate = async () => {
    const nextName = newDegreeName.trim()
    if (!nextName) return

    setCreating(true)
    const isSuccessful = await onCreate(nextName)
    setCreating(false)

    if (isSuccessful) {
      setNewDegreeName('')
    }
  }

  const handleSave = async (degree: ProgramDegreeOption) => {
    const nextName = drafts[degree.id]?.trim() ?? ''
    if (!nextName || nextName === degree.name) return

    setSavingId(degree.id)
    const isSuccessful = await onUpdate(degree.id, nextName)
    setSavingId(null)
    if (isSuccessful) {
      setDrafts((current) => {
        const nextDrafts = { ...current }
        delete nextDrafts[degree.id]
        return nextDrafts
      })
    }
  }

  const handleDelete = async (degreeId: string) => {
    setDeletingId(degreeId)
    await onDelete(degreeId)
    setDeletingId(null)
  }

  return (
    <section className="space-y-4 rounded-lg border border-border p-4">
      <div>
        <h3 className="text-sm font-semibold text-neutral-950 dark:text-neutral-50">Darajalar</h3>
        <p className="text-xs text-neutral-500 dark:text-neutral-400">
          Dasturlar uchun ishlatiladigan daraja ro&apos;yxati. Nomni tahrirlash barcha bog&apos;langan
          dasturlarda ham yangilanadi.
        </p>
      </div>

      <div className="space-y-3">
        {degrees.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border px-4 py-6 text-sm text-neutral-500 dark:text-neutral-400">
            Hozircha darajalar yo&apos;q.
          </div>
        ) : (
          degrees.map((degree) => (
            <div key={degree.id} className="flex gap-2">
              <Input
                value={drafts[degree.id] ?? degree.name}
                onChange={(event) =>
                  setDrafts((current) => ({
                    ...current,
                    [degree.id]: event.target.value,
                  }))
                }
                disabled={!canEdit}
              />
              {canEdit ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={savingId === degree.id}
                  onClick={() => void handleSave(degree)}
                >
                  {savingId === degree.id ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Saqlash'}
                </Button>
              ) : null}
              {canDelete ? (
                <Button
                  type="button"
                  variant="ghost"
                  className="text-destructive hover:text-destructive"
                  disabled={deletingId === degree.id}
                  onClick={() => void handleDelete(degree.id)}
                >
                  {deletingId === degree.id ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Trash2 className="h-4 w-4" />
                  )}
                </Button>
              ) : null}
            </div>
          ))
        )}
      </div>

      {canEdit ? (
        <div className="flex gap-2 border-t border-border pt-4">
          <Input
            value={newDegreeName}
            onChange={(event) => setNewDegreeName(event.target.value)}
            placeholder="Yangi daraja nomi"
          />
          <Button type="button" disabled={creating} onClick={() => void handleCreate()}>
            {creating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
            Qo&apos;shish
          </Button>
        </div>
      ) : null}
    </section>
  )
}
