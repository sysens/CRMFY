'use client'

import { useState } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import type { University, Program } from './types'
import { DEGREE_OPTIONS, CURRENCY_OPTIONS } from './constants'
import { currencyToSelectValue, normalizeCurrencyForStorage } from '@/lib/currency'

interface EditProgramDialogProps {
  university: University | null
  program: Program | null
  onOpenChange: (open: boolean) => void
  onSubmit: (universityId: string, programId: string, formData: FormData) => Promise<boolean>
  onDelete: (universityId: string, programId: string, onSuccess?: () => void) => void
}

export function EditProgramDialog({
  university,
  program,
  onOpenChange,
  onSubmit,
  onDelete,
}: EditProgramDialogProps) {
  if (!university || !program) return null

  return (
    <EditProgramDialogContent
      key={`${university.id}:${program.id}:${program.degree}:${program.currency}`}
      university={university}
      program={program}
      onOpenChange={onOpenChange}
      onSubmit={onSubmit}
      onDelete={onDelete}
    />
  )
}

function EditProgramDialogContent({
  university,
  program,
  onOpenChange,
  onSubmit,
  onDelete,
}: {
  university: University
  program: Program
  onOpenChange: (open: boolean) => void
  onSubmit: (universityId: string, programId: string, formData: FormData) => Promise<boolean>
  onDelete: (universityId: string, programId: string, onSuccess?: () => void) => void
}) {
  const [degree, setDegree] = useState(program.degree ?? (DEGREE_OPTIONS[0]?.label ?? 'Bakalavr'))
  const [currency, setCurrency] = useState(currencyToSelectValue(program.currency ?? 'USD'))

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const formData = new FormData(e.currentTarget)
    formData.set('degree', degree)
    formData.set('currency', normalizeCurrencyForStorage(currency))
    const ok = await onSubmit(university.id, program.id, formData)
    if (ok) onOpenChange(false)
  }

  return (
    <Dialog open={!!program} onOpenChange={() => onOpenChange(false)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Dasturni tahrirlash</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="edit-program-name">Dastur nomi *</Label>
            <Input id="edit-program-name" name="name" defaultValue={program.name} required />
          </div>
          <div className="space-y-2">
            <Label>Daraja *</Label>
            <Select value={degree} onValueChange={setDegree}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Tanlang" />
              </SelectTrigger>
              <SelectContent>
                {DEGREE_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="edit-program-language">Til</Label>
              <Input id="edit-program-language" name="language" defaultValue={program.language} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-program-duration">Davomiyligi (yil)</Label>
              <Input
                id="edit-program-duration"
                name="durationYears"
                type="number"
                min={1}
                max={10}
                defaultValue={program.durationYears}
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label>Stipendiya / to&apos;lov</Label>
            <div className="flex min-w-0">
              <Input
                id="edit-program-tuition"
                name="tuitionFee"
                type="number"
                min={0}
                defaultValue={program.tuitionFee ?? ''}
                placeholder="0"
                className="min-w-0 flex-1 rounded-r-none border-r-0"
              />
              <Select value={currency} onValueChange={setCurrency}>
                <SelectTrigger className="w-24 shrink-0 rounded-l-none">
                  <SelectValue placeholder="Tanlang" />
                </SelectTrigger>
                <SelectContent>
                  {CURRENCY_OPTIONS.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="flex gap-2">
            <Button type="submit" className="flex-1">Saqlash</Button>
            <Button type="button" variant="destructive" onClick={() => onDelete(university.id, program.id, () => onOpenChange(false))}>
              O&apos;chirish
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
