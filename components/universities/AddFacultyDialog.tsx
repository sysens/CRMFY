'use client'

import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { University } from './types'

interface AddFacultyDialogProps {
  university: University | null
  onOpenChange: (open: boolean) => void
  onSubmit: (universityId: string, formData: FormData) => Promise<boolean>
}

export function AddFacultyDialog({ university, onOpenChange, onSubmit }: AddFacultyDialogProps) {
  if (!university) return null

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const formData = new FormData(e.currentTarget)
    const ok = await onSubmit(university.id, formData)
    if (ok) onOpenChange(false)
  }

  return (
    <Dialog open={!!university} onOpenChange={() => onOpenChange(false)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Fakultet qo&apos;shish — {university.name}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="faculty-name">Fakultet nomi *</Label>
            <Input id="faculty-name" name="name" required placeholder="Masalan: Muhandislik fakulteti" />
          </div>
          <Button type="submit" className="w-full">Qo&apos;shish</Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
