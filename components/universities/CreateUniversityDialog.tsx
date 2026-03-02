'use client'

import { useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Plus, Trash2 } from 'lucide-react'
import { DEGREE_OPTIONS, CURRENCY_OPTIONS } from './constants'
import type { CreateUniversityPayload } from './useUniversities'

interface CreateUniversityDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSubmit: (payload: CreateUniversityPayload) => Promise<boolean>
}

const defaultProgram = () => ({
  name: '',
  degree: 'BACHELOR',
  language: 'Turkish',
  durationYears: 4,
  tuitionFee: null as number | null,
  currency: 'USD',
})

type ProgramRow = ReturnType<typeof defaultProgram>

const initialPrograms: ProgramRow[] = [defaultProgram()]

export function CreateUniversityDialog({ open, onOpenChange, onSubmit }: CreateUniversityDialogProps) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [faculties, setFaculties] = useState<string[]>([''])
  const [programs, setPrograms] = useState<ProgramRow[]>(initialPrograms)

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const trimmedName = name.trim()
    if (!trimmedName) return
    const payload: CreateUniversityPayload = {
      name: trimmedName,
      description: description.trim() || null,
      faculties: faculties.map((f) => f.trim()).filter(Boolean),
      programs: programs
        .filter((p) => p.name.trim())
        .map((p) => ({
          name: p.name.trim(),
          degree: p.degree,
          language: p.language || 'Turkish',
          durationYears: p.durationYears ?? 4,
          tuitionFee: p.tuitionFee ?? null,
          currency: p.currency || 'USD',
        })),
    }
    const ok = await onSubmit(payload)
    if (ok) {
      onOpenChange(false)
      setName('')
      setDescription('')
      setFaculties([''])
      setPrograms([defaultProgram()])
    }
  }

  const addFaculty = () => setFaculties((prev) => [...prev, ''])
  const removeFaculty = (index: number) =>
    setFaculties((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== index) : ['']))
  const setFacultyAt = (index: number, value: string) =>
    setFaculties((prev) => prev.map((f, i) => (i === index ? value : f)))

  const addProgram = () => setPrograms((prev) => [...prev, defaultProgram()])
  const removeProgram = (index: number) =>
    setPrograms((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== index) : [defaultProgram()]))
  const setProgramAt = <K extends keyof ProgramRow>(
    index: number,
    field: K,
    value: ProgramRow[K]
  ) => {
    setPrograms((prev) =>
      prev.map((p, i) => (i === index ? { ...p, [field]: value } : p))
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button>
          <Plus className="w-4 h-4 mr-2" />
          Universitet qo&apos;shish
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Yangi universitet</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="name">Nomi *</Label>
            <Input
              id="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              placeholder="Universitet nomi"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="description">Tavsif</Label>
            <Textarea
              id="description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ixtiyoriy"
            />
          </div>

          <div className="space-y-2 border-t pt-4">
            <div className="flex items-center justify-between">
              <Label>Fakultetlar</Label>
              <Button type="button" variant="outline" size="sm" onClick={addFaculty}>
                <Plus className="w-4 h-4 mr-1" />
                Qo&apos;shish
              </Button>
            </div>
            {faculties.map((facultyName, index) => (
              <div key={index} className="flex gap-2">
                <Input
                  value={facultyName}
                  onChange={(e) => setFacultyAt(index, e.target.value)}
                  placeholder={`Fakultet ${index + 1} nomi`}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="shrink-0 text-muted-foreground"
                  onClick={() => removeFaculty(index)}
                  aria-label="O'chirish"
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            ))}
          </div>

          <div className="space-y-2 border-t pt-4">
            <div className="flex items-center justify-between">
              <Label>Dasturlar</Label>
              <Button type="button" variant="outline" size="sm" onClick={addProgram}>
                <Plus className="w-4 h-4 mr-1" />
                Qo&apos;shish
              </Button>
            </div>
            {programs.map((prog, index) => (
              <div key={index} className="rounded-lg border p-3 space-y-2">
                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-muted-foreground"
                    onClick={() => removeProgram(index)}
                    aria-label="O'chirish"
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label className="text-xs">Dastur nomi *</Label>
                    <Input
                      value={prog.name}
                      onChange={(e) => setProgramAt(index, 'name', e.target.value)}
                      placeholder="Dastur nomi"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Daraja</Label>
                    <Select
                      value={prog.degree}
                      onValueChange={(v) => setProgramAt(index, 'degree', v)}
                    >
                      <SelectTrigger>
                        <SelectValue />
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
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label className="text-xs">Til</Label>
                    <Input
                      value={prog.language}
                      onChange={(e) => setProgramAt(index, 'language', e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Davomiyligi (yil)</Label>
                    <Input
                      type="number"
                      min={1}
                      max={10}
                      value={prog.durationYears}
                      onChange={(e) =>
                        setProgramAt(index, 'durationYears', parseInt(e.target.value, 10) || 4)
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">To&apos;lov (ixtiyoriy)</Label>
                    <Input
                      type="number"
                      min={0}
                      value={prog.tuitionFee ?? ''}
                      onChange={(e) =>
                        setProgramAt(
                          index,
                          'tuitionFee',
                          e.target.value === '' ? null : parseInt(e.target.value, 10)
                        )
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Valyuta</Label>
                    <Select
                      value={prog.currency}
                      onValueChange={(v) => setProgramAt(index, 'currency', v)}
                    >
                      <SelectTrigger>
                        <SelectValue />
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
              </div>
            ))}
          </div>

          <Button type="submit" className="w-full">
            Saqlash
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
