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
import type { University } from './types'
import { DEGREE_OPTIONS, CURRENCY_OPTIONS } from './constants'
import { currencyToSelectValue, normalizeCurrencyForStorage } from '@/lib/currency'

interface AddProgramDialogProps {
  university: University | null
  onOpenChange: (open: boolean) => void
  onSubmit: (universityId: string, formData: FormData) => Promise<boolean>
}

export function AddProgramDialog({ university, onOpenChange, onSubmit }: AddProgramDialogProps) {
  const [degree, setDegree] = useState(DEGREE_OPTIONS[0]?.label ?? 'Bakalavr')
  const [currency, setCurrency] = useState(currencyToSelectValue('USD'))

  if (!university) return null

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const formData = new FormData(e.currentTarget)
    formData.set('degree', degree)
    formData.set('currency', normalizeCurrencyForStorage(currency))
    const ok = await onSubmit(university.id, formData)
    if (ok) onOpenChange(false)
  }

  return (
    <Dialog open={!!university} onOpenChange={() => onOpenChange(false)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Dastur qo&apos;shish — {university.name}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="program-name">Dastur nomi *</Label>
            <Input id="program-name" name="name" required placeholder="Masalan: Kompyuter injiniringi" />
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
              <Label htmlFor="program-language">Til</Label>
              <Input id="program-language" name="language" defaultValue="Turkish" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="program-duration">Davomiyligi (yil)</Label>
              <Input id="program-duration" name="durationYears" type="number" min={1} max={10} defaultValue={4} />
            </div>
          </div>
          <div className="space-y-2">
            <Label>Stipendiya / to&apos;lov (ixtiyoriy)</Label>
            <div className="flex min-w-0">
              <Input
                id="program-tuition"
                name="tuitionFee"
                type="number"
                min={0}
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
          <Button type="submit" className="w-full">Qo&apos;shish</Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
