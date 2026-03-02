'use client'

import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { University, Faculty } from './types'

interface EditFacultyDialogProps {
  university: University | null
  faculty: Faculty | null
  onOpenChange: (open: boolean) => void
  onSubmit: (universityId: string, facultyId: string, formData: FormData) => Promise<boolean>
  onDelete: (universityId: string, facultyId: string, onSuccess?: () => void) => void
}

export function EditFacultyDialog({
  university,
  faculty,
  onOpenChange,
  onSubmit,
  onDelete,
}: EditFacultyDialogProps) {
  if (!university || !faculty) return null

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const formData = new FormData(e.currentTarget)
    const ok = await onSubmit(university.id, faculty.id, formData)
    if (ok) onOpenChange(false)
  }

  return (
    <Dialog open={!!faculty} onOpenChange={() => onOpenChange(false)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Fakultetni tahrirlash</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="edit-faculty-name">Fakultet nomi *</Label>
            <Input id="edit-faculty-name" name="name" defaultValue={faculty.name} required />
          </div>
          <div className="flex gap-2">
            <Button type="submit" className="flex-1">Saqlash</Button>
            <Button type="button" variant="destructive" onClick={() => onDelete(university.id, faculty.id, () => onOpenChange(false))}>
              O&apos;chirish
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
