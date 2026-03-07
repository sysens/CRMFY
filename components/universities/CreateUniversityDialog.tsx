'use client'

import { useEffect, useMemo, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'

import {
  buildCustomFieldPayload,
  getMissingRequiredCustomFields,
  type CustomFieldFormValue,
} from '@/lib/client/custom-fields'
import { normalizeCurrencyForStorage } from '@/lib/currency'
import { CustomFieldValueInput } from '@/components/custom-fields/CustomFieldValueInput'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'

import { DEGREE_OPTIONS } from './constants'
import { ProgramGroupCard } from './ProgramGroupCard'
import { ProgramGroupDialog } from './ProgramGroupDialog'
import {
  createEmptyProgramGroup,
  flattenProgramGroupsForCreate,
  normalizeDegreeSelection,
} from './program-group-utils'
import type {
  CreateUniversityPayload,
  FacultySelectOption,
  ProgramDegreeOption,
  ProgramGroupDraft,
  UniversityCustomFieldDefinition,
} from './types'

interface CreateUniversityDialogProps {
  open: boolean
  canCreate: boolean
  degreeOptions: ProgramDegreeOption[]
  customFieldDefinitions: UniversityCustomFieldDefinition[]
  onCreateProgramDegree: (name: string) => Promise<ProgramDegreeOption | null>
  onUpdateProgramDegree: (id: string, name: string) => Promise<ProgramDegreeOption | null>
  onDeleteProgramDegree: (id: string) => Promise<boolean>
  onOpenChange: (open: boolean) => void
  onSubmit: (payload: CreateUniversityPayload) => Promise<boolean>
}

export function CreateUniversityDialog({
  open,
  canCreate,
  degreeOptions,
  customFieldDefinitions,
  onCreateProgramDegree,
  onUpdateProgramDegree,
  onDeleteProgramDegree,
  onOpenChange,
  onSubmit,
}: CreateUniversityDialogProps) {
  const fallbackDegreeName = degreeOptions[0]?.name || DEGREE_OPTIONS[0]?.label || 'Bakalavr'
  const [name, setName] = useState('')
  const [country, setCountry] = useState('Turkey')
  const [city, setCity] = useState('Istanbul')
  const [website, setWebsite] = useState('')
  const [logoUrl, setLogoUrl] = useState('')
  const [description, setDescription] = useState('')
  const [isActive, setIsActive] = useState(true)
  const [faculties, setFaculties] = useState<string[]>([''])
  const [programs, setPrograms] = useState<ProgramGroupDraft[]>([])
  const [programDialogOpen, setProgramDialogOpen] = useState(false)
  const [editingProgramIndex, setEditingProgramIndex] = useState<number | null>(null)
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, CustomFieldFormValue>>(
    {}
  )
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const facultyOptions = useMemo(
    () =>
      Array.from(
        new Set(
          faculties
            .map((faculty) => faculty.trim())
            .filter(Boolean)
        )
      ),
    [faculties]
  )
  const facultySelectOptions = useMemo<FacultySelectOption[]>(
    () => facultyOptions.map((faculty) => ({ value: faculty, label: faculty })),
    [facultyOptions]
  )
  const editingProgram =
    editingProgramIndex === null ? null : (programs[editingProgramIndex] ?? null)

  useEffect(() => {
    setPrograms((current) =>
      current.map((program) => ({
        ...program,
        degrees: normalizeDegreeSelection(program.degrees, fallbackDegreeName),
      }))
    )
  }, [fallbackDegreeName])

  const resetForm = () => {
    setName('')
    setCountry('Turkey')
    setCity('Istanbul')
    setWebsite('')
    setLogoUrl('')
    setDescription('')
    setIsActive(true)
    setFaculties([''])
    setPrograms([])
    setProgramDialogOpen(false)
    setEditingProgramIndex(null)
    setCustomFieldValues({})
    setFormError(null)
  }

  const setFacultyAt = (index: number, value: string) => {
    setFaculties((current) =>
      current.map((faculty, currentIndex) => (currentIndex === index ? value : faculty))
    )
  }

  const addFaculty = () => {
    setFaculties((current) => [...current, ''])
  }

  const removeFaculty = (index: number) => {
    setFaculties((current) => {
      if (current.length === 1) {
        return ['']
      }

      return current.filter((_, currentIndex) => currentIndex !== index)
    })
  }

  const handleProgramSubmit = async (draft: ProgramGroupDraft) => {
    setPrograms((current) => {
      if (editingProgramIndex === null) {
        return [draft, ...current]
      }

      return current.map((program, currentIndex) =>
        currentIndex === editingProgramIndex ? draft : program
      )
    })
    setEditingProgramIndex(null)
    return true
  }

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setFormError(null)

    const trimmedName = name.trim()
    if (!trimmedName) {
      setFormError('Universitet nomini kiriting')
      return
    }

    const missingRequiredFields = getMissingRequiredCustomFields(
      customFieldDefinitions,
      customFieldValues
    )
    if (missingRequiredFields.length > 0) {
      setFormError(`Majburiy maydonlar to'ldirilmagan: ${missingRequiredFields.join(', ')}`)
      return
    }

    const payload: CreateUniversityPayload = {
      name: trimmedName,
      country: country.trim() || 'Turkey',
      city: city.trim() || 'Istanbul',
      website: website.trim() || null,
      logoUrl: logoUrl.trim() || null,
      description: description.trim() || null,
      isActive,
      faculties: facultyOptions.map((facultyName) => ({ name: facultyName })),
      programs: flattenProgramGroupsForCreate(programs).map((program) => ({
        ...program,
        currency: normalizeCurrencyForStorage(program.currency),
      })),
      customFields: buildCustomFieldPayload(customFieldValues),
    }

    setSubmitting(true)
    const isSuccessful = await onSubmit(payload)
    setSubmitting(false)

    if (isSuccessful) {
      resetForm()
      onOpenChange(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          resetForm()
        }

        onOpenChange(nextOpen)
      }}
    >
      <DialogTrigger asChild>
        <Button disabled={!canCreate}>
          <Plus className="mr-2 h-4 w-4" />
          Universitet qo'shish
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-5xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Yangi universitet</DialogTitle>
          <DialogDescription>
            Universitet kartasi, fakultetlar, dasturlar va universitetga tegishli
            qo'shimcha maydonlarni birga yarating.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-6">
          {formError ? (
            <div className="rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {formError}
            </div>
          ) : null}

          <section className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="university-name">Nomi</Label>
              <Input
                id="university-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Masalan: Istanbul Aydin University"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="university-city">Shahar</Label>
              <Input
                id="university-city"
                value={city}
                onChange={(event) => setCity(event.target.value)}
                placeholder="Istanbul"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="university-country">Mamlakat</Label>
              <Input
                id="university-country"
                value={country}
                onChange={(event) => setCountry(event.target.value)}
                placeholder="Turkey"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="university-website">Veb-sayt</Label>
              <Input
                id="university-website"
                type="url"
                value={website}
                onChange={(event) => setWebsite(event.target.value)}
                placeholder="https://example.edu"
              />
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="university-logo">Logo URL</Label>
              <Input
                id="university-logo"
                type="url"
                value={logoUrl}
                onChange={(event) => setLogoUrl(event.target.value)}
                placeholder="https://cdn.example.edu/logo.png"
              />
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="university-description">Tavsif</Label>
              <Textarea
                id="university-description"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="Universitet haqida qisqacha ma'lumot"
                rows={4}
              />
            </div>
            <div className="flex items-center justify-between rounded-lg border border-border px-4 py-3 md:col-span-2">
              <div className="space-y-1">
                <p className="text-sm font-medium text-foreground">Faol holat</p>
                <p className="text-xs text-muted-foreground">
                  Faol bo'lmagan universitetlar listda saqlanadi, lekin yangi oqimlarda cheklanishi mumkin.
                </p>
              </div>
              <Switch checked={isActive} onCheckedChange={setIsActive} />
            </div>
          </section>

          <section className="space-y-4 rounded-lg border border-border p-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-foreground">Fakultetlar</h3>
                <p className="text-xs text-muted-foreground">
                  Dasturlarni fakultetlarga bog'lash uchun ro'yxatni oldindan kiriting.
                </p>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={addFaculty}>
                <Plus className="mr-2 h-4 w-4" />
                Fakultet qo'shish
              </Button>
            </div>

            <div className="space-y-2">
              {faculties.map((faculty, index) => (
                <div key={`faculty-${index}`} className="flex gap-2">
                  <Input
                    value={faculty}
                    onChange={(event) => setFacultyAt(index, event.target.value)}
                    placeholder={`Fakultet ${index + 1} nomi`}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="text-muted-foreground"
                    onClick={() => removeFaculty(index)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>
          </section>

          <section className="space-y-4 rounded-lg border border-border p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h3 className="text-sm font-semibold text-foreground">Dasturlar</h3>
                <p className="text-xs text-muted-foreground">
                  Dasturlar grouped ko'rinishda saqlanadi, har biri ichida bir nechta daraja tanlanishi mumkin.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setEditingProgramIndex(null)
                  setProgramDialogOpen(true)
                }}
              >
                <Plus className="mr-2 h-4 w-4" />
                Dastur qo'shish
              </Button>
            </div>

            {programs.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
                Hozircha dastur qo'shilmagan. Yuqoridagi tugma orqali dastur qo'shing.
              </div>
            ) : (
              <div className="space-y-3">
                {programs.map((program, index) => (
                  <ProgramGroupCard
                    key={`${program.name}-${program.degrees.join('-')}-${index}`}
                    program={program}
                    onEdit={() => {
                      setEditingProgramIndex(index)
                      setProgramDialogOpen(true)
                    }}
                    onDelete={() =>
                      setPrograms((current) =>
                        current.filter((_, currentIndex) => currentIndex !== index)
                      )
                    }
                  />
                ))}
              </div>
            )}
          </section>

          {customFieldDefinitions.length > 0 ? (
            <section className="space-y-4 rounded-lg border border-border p-4">
              <div>
                <h3 className="text-sm font-semibold text-foreground">Universitet maydonlari</h3>
                <p className="text-xs text-muted-foreground">
                  Settingsdagi `Xizmat yo'nalishi = Universitet` va `Tur = Universitet`
                  maydonlari shu yerda chiqadi.
                </p>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                {customFieldDefinitions.map((field) => (
                  <div key={field.id} className="space-y-2">
                    <Label>
                      {field.label}
                      {field.required ? <span className="ml-1 text-destructive">*</span> : null}
                    </Label>
                    <CustomFieldValueInput
                      field={field}
                      value={customFieldValues[field.id]}
                      disabled={submitting}
                      onChange={(value) =>
                        setCustomFieldValues((current) => ({
                          ...current,
                          [field.id]: value,
                        }))
                      }
                    />
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          <div className="flex justify-end gap-3">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Bekor qilish
            </Button>
            <Button type="submit" disabled={submitting || !canCreate}>
              Saqlash
            </Button>
          </div>
        </form>

        <ProgramGroupDialog
          open={programDialogOpen}
          title={editingProgram ? 'Dasturni tahrirlash' : 'Yangi dastur'}
          description={
            editingProgram
              ? "Dastur maydonlarini yangilang. Tanlangan darajalar alohida program row'lar sifatida saqlanadi."
              : "Yangi dastur qo'shing va u qaysi darajalarda mavjudligini bir martada belgilang."
          }
          submitLabel={editingProgram ? 'Yangilash' : "Dastur qo'shish"}
          degreeOptions={degreeOptions}
          facultyOptions={facultySelectOptions}
          initialValue={editingProgram ?? createEmptyProgramGroup(fallbackDegreeName)}
          onCreateProgramDegree={onCreateProgramDegree}
          onUpdateProgramDegree={onUpdateProgramDegree}
          onDeleteProgramDegree={onDeleteProgramDegree}
          onOpenChange={(nextOpen) => {
            setProgramDialogOpen(nextOpen)
            if (!nextOpen) {
              setEditingProgramIndex(null)
            }
          }}
          onSubmit={handleProgramSubmit}
        />
      </DialogContent>
    </Dialog>
  )
}
