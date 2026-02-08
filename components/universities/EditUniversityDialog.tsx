'use client'

import { useState, useRef, useEffect } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Plus, Trash2 } from 'lucide-react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { DEGREE_OPTIONS, CURRENCY_OPTIONS } from './constants'
import type { University, Faculty, Program } from './types'

function getDegreeLabel(value: string): string {
  return DEGREE_OPTIONS.find((o) => o.value === value)?.label ?? value
}

interface EditUniversityDialogProps {
  university: University | null
  onOpenChange: (open: boolean) => void
  onSubmit: (id: string, formData: FormData) => Promise<boolean>
  onAddFaculty: (universityId: string, formData: FormData) => Promise<boolean>
  onUpdateFaculty: (universityId: string, facultyId: string, formData: FormData) => Promise<boolean>
  onDeleteFaculty: (universityId: string, facultyId: string, onSuccess?: () => void) => void
  onAddProgram: (universityId: string, formData: FormData) => Promise<boolean>
  onUpdateProgram: (universityId: string, programId: string, formData: FormData) => Promise<boolean>
  onDeleteProgram: (universityId: string, programId: string, onSuccess?: () => void) => void
}

export function EditUniversityDialog({
  university,
  onOpenChange,
  onSubmit,
  onAddFaculty,
  onUpdateFaculty,
  onDeleteFaculty,
  onAddProgram,
  onUpdateProgram,
  onDeleteProgram,
}: EditUniversityDialogProps) {
  const [newFacultyName, setNewFacultyName] = useState('')
  const [addingFaculty, setAddingFaculty] = useState(false)
  const [newProgram, setNewProgram] = useState(false)
  const [editingProgramId, setEditingProgramId] = useState<string | null>(null)

  if (!university) return null

  const handleUniversitySubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const formData = new FormData(e.currentTarget)
    const ok = await onSubmit(university.id, formData)
    if (ok) onOpenChange(false)
  }

  const handleAddFaculty = async () => {
    const name = newFacultyName.trim()
    if (!name) return
    const formData = new FormData()
    formData.set('name', name)
    const ok = await onAddFaculty(university.id, formData)
    if (ok) {
      setNewFacultyName('')
      setAddingFaculty(false)
    }
  }

  const handleFacultyNameBlur = async (faculty: Faculty, newName: string) => {
    const trimmed = newName.trim()
    if (trimmed === faculty.name || !trimmed) return
    const formData = new FormData()
    formData.set('name', trimmed)
    await onUpdateFaculty(university.id, faculty.id, formData)
  }

  const handleAddProgramSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = e.currentTarget
    const formData = new FormData(form)
    const ok = await onAddProgram(university.id, formData)
    if (ok) {
      setNewProgram(false)
      form.reset()
    }
  }

  const handleUpdateProgramSubmit = async (e: React.FormEvent<HTMLFormElement>, program: Program) => {
    e.preventDefault()
    const form = e.currentTarget
    const formData = new FormData()
    const get = (name: string) => {
      const el = form.querySelector<HTMLInputElement>(`input[name="${name}"]`)
      return el?.value ?? ''
    }
    formData.set('name', (form.querySelector('input[name="programName"]') as HTMLInputElement | null)?.value?.trim() ?? '')
    formData.set('degree', get('degree'))
    formData.set('currency', get('currency'))
    formData.set('language', get('language'))
    formData.set('durationYears', get('durationYears'))
    formData.set('tuitionFee', get('tuitionFee'))
    const ok = await onUpdateProgram(university.id, program.id, formData)
    if (ok) setEditingProgramId(null)
  }

  const faculties = university.faculties ?? []
  const programs = university.programs ?? []

  return (
    <Dialog open={!!university} onOpenChange={() => onOpenChange(false)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Universitetni tahrirlash</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <form onSubmit={handleUniversitySubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="edit-name">Nomi *</Label>
              <Input id="edit-name" name="name" defaultValue={university.name} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-description">Tavsif</Label>
              <Textarea
                id="edit-description"
                name="description"
                defaultValue={university.description ?? ''}
              />
            </div>
            <Button type="submit" className="w-full">
              Universitetni saqlash
            </Button>
          </form>

          <div className="space-y-2 border-t pt-4">
            <div className="flex items-center justify-between">
              <Label>Fakultetlar</Label>
              {!addingFaculty ? (
                <Button type="button" variant="outline" size="sm" onClick={() => setAddingFaculty(true)}>
                  <Plus className="w-4 h-4 mr-1" />
                  Qo&apos;shish
                </Button>
              ) : null}
            </div>
            {faculties.map((f) => (
              <div key={f.id} className="flex gap-2">
                <Input
                  defaultValue={f.name}
                  onBlur={(e) => handleFacultyNameBlur(f, e.target.value)}
                  placeholder="Fakultet nomi"
                  className="flex-1"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="shrink-0 text-destructive hover:text-destructive"
                  onClick={() => onDeleteFaculty(university.id, f.id)}
                  aria-label="O'chirish"
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            ))}
            {addingFaculty && (
              <div className="flex gap-2">
                <Input
                  value={newFacultyName}
                  onChange={(e) => setNewFacultyName(e.target.value)}
                  placeholder="Yangi fakultet nomi"
                  onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddFaculty())}
                />
                <Button type="button" onClick={handleAddFaculty} disabled={!newFacultyName.trim()}>
                  Qo&apos;shish
                </Button>
                <Button type="button" variant="ghost" onClick={() => setAddingFaculty(false)}>
                  Bekor
                </Button>
              </div>
            )}
          </div>

          <div className="space-y-2 border-t pt-4">
            <div className="flex items-center justify-between">
              <Label>Dasturlar</Label>
              {!newProgram ? (
                <Button type="button" variant="outline" size="sm" onClick={() => setNewProgram(true)}>
                  <Plus className="w-4 h-4 mr-1" />
                  Qo&apos;shish
                </Button>
              ) : null}
            </div>
            {programs.map((prog) =>
              editingProgramId === prog.id ? (
                <ProgramForm
                  key={prog.id}
                  program={prog}
                  onSave={(e) => handleUpdateProgramSubmit(e, prog)}
                  onCancel={() => setEditingProgramId(null)}
                />
              ) : (
                <div key={prog.id} className="flex items-center justify-between rounded-lg border p-3">
                  <div>
                    <span className="font-medium">{prog.name}</span>
                    <span className="text-muted-foreground ml-2">({getDegreeLabel(prog.degree)})</span>
                  </div>
                  <div className="flex gap-1">
                    <Button type="button" variant="ghost" size="sm" onClick={() => setEditingProgramId(prog.id)}>
                      Tahrirlash
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="text-destructive"
                      onClick={() => onDeleteProgram(university.id, prog.id)}
                      aria-label="O'chirish"
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              )
            )}
            {newProgram && (
              <form onSubmit={handleAddProgramSubmit} className="rounded-lg border p-3 space-y-2">
                <ProgramFormFields />
                <div className="flex gap-2">
                  <Button type="submit">Qo&apos;shish</Button>
                  <Button type="button" variant="ghost" onClick={() => setNewProgram(false)}>
                    Bekor
                  </Button>
                </div>
              </form>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function ProgramFormFields() {
  const [degree, setDegree] = useState('BACHELOR')
  const [currency, setCurrency] = useState('USD')
  return (
    <>
      <input type="hidden" name="degree" value={degree} />
      <input type="hidden" name="currency" value={currency} />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label className="text-xs">Dastur nomi *</Label>
          <Input name="name" required placeholder="Dastur nomi" />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Daraja</Label>
          <Select value={degree} onValueChange={setDegree}>
            <SelectTrigger className="w-full">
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
          <Input name="language" defaultValue="Turkish" />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Davomiyligi (yil)</Label>
          <Input name="durationYears" type="number" min={1} max={10} defaultValue={4} />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">To&apos;lov (ixtiyoriy)</Label>
          <Input name="tuitionFee" type="number" min={0} placeholder="0" />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Valyuta</Label>
          <Select value={currency} onValueChange={setCurrency}>
            <SelectTrigger className="w-full">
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
    </>
  )
}

function ProgramForm({
  program,
  onSave,
  onCancel,
}: {
  program: Program
  onSave: (e: React.FormEvent<HTMLFormElement>) => void
  onCancel: () => void
}) {
  const [degree, setDegree] = useState(program.degree)
  const [currency, setCurrency] = useState(program.currency)
  const degreeInputRef = useRef<HTMLInputElement>(null)
  const currencyInputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (degreeInputRef.current) degreeInputRef.current.value = degree
  }, [degree])
  useEffect(() => {
    if (currencyInputRef.current) currencyInputRef.current.value = currency
  }, [currency])
  return (
    <form onSubmit={onSave} className="rounded-lg border p-3 space-y-2">
      <input ref={degreeInputRef} type="hidden" name="degree" value={degree} readOnly aria-hidden />
      <input ref={currencyInputRef} type="hidden" name="currency" value={currency} readOnly aria-hidden />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label className="text-xs">Dastur nomi *</Label>
          <Input name="programName" defaultValue={program.name} required />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Daraja</Label>
          <Select value={degree} onValueChange={setDegree}>
            <SelectTrigger className="w-full">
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
          <Input name="language" defaultValue={program.language} />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Davomiyligi (yil)</Label>
          <Input name="durationYears" type="number" min={1} max={10} defaultValue={program.durationYears} />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">To&apos;lov (ixtiyoriy)</Label>
          <Input name="tuitionFee" type="number" min={0} defaultValue={program.tuitionFee ?? ''} />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Valyuta</Label>
          <Select value={currency} onValueChange={setCurrency}>
            <SelectTrigger className="w-full">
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
      <div className="flex gap-2">
        <Button type="submit">Saqlash</Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Bekor
        </Button>
      </div>
    </form>
  )
}