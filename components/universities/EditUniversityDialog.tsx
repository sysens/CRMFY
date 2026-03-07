'use client'

import { useEffect, useMemo, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'

import {
  buildCustomFieldPayload,
  getMissingRequiredCustomFields,
  parseCustomFieldFormValues,
  type CustomFieldFormValue,
} from '@/lib/client/custom-fields'
import { CustomFieldValueInput } from '@/components/custom-fields/CustomFieldValueInput'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'

import { CURRENCY_OPTIONS, DEGREE_OPTIONS } from './constants'
import { currencyToSelectValue, normalizeCurrencyForStorage } from '@/lib/currency'
import type {
  Faculty,
  FacultyPayload,
  Program,
  ProgramDegreeOption,
  ProgramPayload,
  University,
  UniversityCustomFieldDefinition,
  UniversityProgramDraft,
  UpdateUniversityPayload,
} from './types'

interface EditUniversityDialogProps {
  university: University | null
  canEdit: boolean
  canDelete: boolean
  degreeOptions: ProgramDegreeOption[]
  customFieldDefinitions: UniversityCustomFieldDefinition[]
  onOpenChange: (open: boolean) => void
  onSubmit: (id: string, payload: UpdateUniversityPayload) => Promise<boolean>
  onAddFaculty: (universityId: string, payload: FacultyPayload) => Promise<boolean>
  onUpdateFaculty: (
    universityId: string,
    facultyId: string,
    payload: FacultyPayload
  ) => Promise<boolean>
  onDeleteFaculty: (universityId: string, facultyId: string) => Promise<boolean>
  onAddProgram: (universityId: string, payload: ProgramPayload) => Promise<boolean>
  onUpdateProgram: (
    universityId: string,
    programId: string,
    payload: ProgramPayload
  ) => Promise<boolean>
  onDeleteProgram: (universityId: string, programId: string) => Promise<boolean>
}

type UniversityFormState = {
  name: string
  country: string
  city: string
  website: string
  logoUrl: string
  description: string
  isActive: boolean
}

function createProgramDraft(program?: Program): UniversityProgramDraft {
  return {
    id: program?.id,
    name: program?.name ?? '',
    facultyId: program?.facultyId ?? null,
    facultyName: program?.faculty?.name ?? null,
    degree: program?.degree ?? 'Bakalavr',
    language: program?.language ?? 'Turkish',
    durationYears: program?.durationYears ?? 4,
    tuitionFee: program?.tuitionFee ?? null,
    currency: currencyToSelectValue(program?.currency ?? 'USD'),
    description: program?.description ?? null,
    requirements: program?.requirements ?? null,
    isActive: program?.isActive ?? true,
  }
}

function getInitialFormState(university: University | null): UniversityFormState {
  return {
    name: university?.name ?? '',
    country: university?.country ?? 'Turkey',
    city: university?.city ?? 'Istanbul',
    website: university?.website ?? '',
    logoUrl: university?.logoUrl ?? '',
    description: university?.description ?? '',
    isActive: university?.isActive ?? true,
  }
}

function toProgramPayload(program: UniversityProgramDraft): ProgramPayload {
  return {
    name: program.name.trim(),
    facultyId: program.facultyId || null,
    degree: program.degree,
    language: program.language.trim() || 'Turkish',
    durationYears: program.durationYears || 4,
    tuitionFee: program.tuitionFee ?? null,
    currency: normalizeCurrencyForStorage(program.currency),
    description: program.description?.trim() || null,
    requirements: program.requirements?.trim() || null,
    isActive: program.isActive,
  }
}

export function EditUniversityDialog({
  university,
  canEdit,
  canDelete,
  degreeOptions,
  customFieldDefinitions,
  onOpenChange,
  onSubmit,
  onAddFaculty,
  onUpdateFaculty,
  onDeleteFaculty,
  onAddProgram,
  onUpdateProgram,
  onDeleteProgram,
}: EditUniversityDialogProps) {
  const [formState, setFormState] = useState<UniversityFormState>(getInitialFormState(university))
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, CustomFieldFormValue>>(
    {}
  )
  const [facultyEdits, setFacultyEdits] = useState<Record<string, string>>({})
  const [programEdits, setProgramEdits] = useState<Record<string, UniversityProgramDraft>>({})
  const [newFacultyName, setNewFacultyName] = useState('')
  const [newProgram, setNewProgram] = useState<UniversityProgramDraft>(createProgramDraft())
  const [savingUniversity, setSavingUniversity] = useState(false)
  const [savingFacultyId, setSavingFacultyId] = useState<string | null>(null)
  const [savingProgramId, setSavingProgramId] = useState<string | null>(null)
  const [deletingFacultyId, setDeletingFacultyId] = useState<string | null>(null)
  const [deletingProgramId, setDeletingProgramId] = useState<string | null>(null)
  const [addingFaculty, setAddingFaculty] = useState(false)
  const [addingProgram, setAddingProgram] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const fallbackDegreeName = degreeOptions[0]?.name || DEGREE_OPTIONS[0]?.label || 'Bakalavr'
  const resolvedDegreeOptions = degreeOptions.length > 0
    ? degreeOptions
    : DEGREE_OPTIONS.map((option) => ({
        id: option.value,
        name: option.label,
        order: 0,
      }))

  useEffect(() => {
    setFormState(getInitialFormState(university))
    setCustomFieldValues(parseCustomFieldFormValues(university?.customFields))
    setFacultyEdits(
      Object.fromEntries((university?.faculties ?? []).map((faculty) => [faculty.id, faculty.name]))
    )
    setProgramEdits(
      Object.fromEntries(
        (university?.programs ?? []).map((program) => [program.id, createProgramDraft(program)])
      )
    )
    setNewFacultyName('')
    setNewProgram({ ...createProgramDraft(), degree: fallbackDegreeName })
    setFormError(null)
  }, [fallbackDegreeName, university])

  const faculties = university?.faculties ?? []
  const facultyOptions = useMemo(
    () => faculties.map((faculty) => ({ id: faculty.id, name: faculty.name })),
    [faculties]
  )

  if (!university) {
    return null
  }

  const handleUniversitySubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setFormError(null)

    const missingRequiredFields = getMissingRequiredCustomFields(
      customFieldDefinitions,
      customFieldValues
    )
    if (missingRequiredFields.length > 0) {
      setFormError(`Majburiy maydonlar to'ldirilmagan: ${missingRequiredFields.join(', ')}`)
      return
    }

    const payload: UpdateUniversityPayload = {
      name: formState.name.trim(),
      country: formState.country.trim() || 'Turkey',
      city: formState.city.trim() || 'Istanbul',
      website: formState.website.trim() || null,
      logoUrl: formState.logoUrl.trim() || null,
      description: formState.description.trim() || null,
      isActive: formState.isActive,
      customFields: buildCustomFieldPayload(customFieldValues),
    }

    setSavingUniversity(true)
    const isSuccessful = await onSubmit(university.id, payload)
    setSavingUniversity(false)

    if (isSuccessful) {
      setFormError(null)
    }
  }

  const handleFacultySave = async (faculty: Faculty) => {
    const nextName = facultyEdits[faculty.id]?.trim()
    if (!nextName || nextName === faculty.name) {
      return
    }

    setSavingFacultyId(faculty.id)
    await onUpdateFaculty(university.id, faculty.id, { name: nextName })
    setSavingFacultyId(null)
  }

  const handleFacultyDelete = async (facultyId: string) => {
    setDeletingFacultyId(facultyId)
    await onDeleteFaculty(university.id, facultyId)
    setDeletingFacultyId(null)
  }

  const handleAddFacultyClick = async () => {
    const nextName = newFacultyName.trim()
    if (!nextName) {
      return
    }

    setAddingFaculty(true)
    const isSuccessful = await onAddFaculty(university.id, { name: nextName })
    setAddingFaculty(false)

    if (isSuccessful) {
      setNewFacultyName('')
    }
  }

  const handleProgramSave = async (program: Program) => {
    const draft = programEdits[program.id]
    if (!draft || !draft.name.trim()) {
      return
    }

    setSavingProgramId(program.id)
    await onUpdateProgram(university.id, program.id, toProgramPayload(draft))
    setSavingProgramId(null)
  }

  const handleProgramDelete = async (programId: string) => {
    setDeletingProgramId(programId)
    await onDeleteProgram(university.id, programId)
    setDeletingProgramId(null)
  }

  const handleAddProgramClick = async () => {
    if (!newProgram.name.trim()) {
      return
    }

    setAddingProgram(true)
    const isSuccessful = await onAddProgram(university.id, toProgramPayload(newProgram))
    setAddingProgram(false)

    if (isSuccessful) {
      setNewProgram({ ...createProgramDraft(), degree: fallbackDegreeName })
    }
  }

  return (
    <Dialog open={Boolean(university)} onOpenChange={(open) => !open && onOpenChange(false)}>
      <DialogContent className="max-h-[90vh] max-w-5xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Universitetni tahrirlash</DialogTitle>
          <DialogDescription>
            Universitet kartasi, fakultetlar, dasturlar va universitetga tegishli
            qo'shimcha maydonlarni shu oynada boshqaring.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6">
          <div className="flex flex-wrap gap-2">
            <Badge variant={university.isActive ? 'default' : 'secondary'}>
              {university.isActive ? 'Faol' : 'Faol emas'}
            </Badge>
            <Badge variant="outline">{university.uniqueStudentCount ?? 0} talaba</Badge>
            <Badge variant="outline">{university._count?.applications ?? 0} ariza</Badge>
          </div>

          {formError ? (
            <div className="rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {formError}
            </div>
          ) : null}

          <form onSubmit={handleUniversitySubmit} className="space-y-4 rounded-lg border border-border p-4">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="edit-university-name">Nomi</Label>
                <Input
                  id="edit-university-name"
                  value={formState.name}
                  onChange={(event) =>
                    setFormState((current) => ({ ...current, name: event.target.value }))
                  }
                  disabled={!canEdit}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-university-city">Shahar</Label>
                <Input
                  id="edit-university-city"
                  value={formState.city}
                  onChange={(event) =>
                    setFormState((current) => ({ ...current, city: event.target.value }))
                  }
                  disabled={!canEdit}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-university-country">Mamlakat</Label>
                <Input
                  id="edit-university-country"
                  value={formState.country}
                  onChange={(event) =>
                    setFormState((current) => ({ ...current, country: event.target.value }))
                  }
                  disabled={!canEdit}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-university-website">Veb-sayt</Label>
                <Input
                  id="edit-university-website"
                  type="url"
                  value={formState.website}
                  onChange={(event) =>
                    setFormState((current) => ({ ...current, website: event.target.value }))
                  }
                  disabled={!canEdit}
                />
              </div>
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="edit-university-logo">Logo URL</Label>
                <Input
                  id="edit-university-logo"
                  type="url"
                  value={formState.logoUrl}
                  onChange={(event) =>
                    setFormState((current) => ({ ...current, logoUrl: event.target.value }))
                  }
                  disabled={!canEdit}
                />
              </div>
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="edit-university-description">Tavsif</Label>
                <Textarea
                  id="edit-university-description"
                  value={formState.description}
                  onChange={(event) =>
                    setFormState((current) => ({ ...current, description: event.target.value }))
                  }
                  disabled={!canEdit}
                  rows={4}
                />
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border px-4 py-3 md:col-span-2">
                <div className="space-y-1">
                  <p className="text-sm font-medium text-foreground">Faol holat</p>
                  <p className="text-xs text-muted-foreground">
                    Faol bo'lmagan universitet listda qoladi, lekin yangi oqimlarda cheklanadi.
                  </p>
                </div>
                <Switch
                  checked={formState.isActive}
                  onCheckedChange={(checked) =>
                    setFormState((current) => ({ ...current, isActive: checked }))
                  }
                  disabled={!canEdit}
                />
              </div>
            </div>

            {customFieldDefinitions.length > 0 ? (
              <div className="space-y-4 border-t border-border pt-4">
                <div>
                  <h3 className="text-sm font-semibold text-foreground">Universitet maydonlari</h3>
                  <p className="text-xs text-muted-foreground">
                    `Universitet` yo'nalishi uchun yaratilgan custom fieldlar shu yerda saqlanadi.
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
                        disabled={!canEdit || savingUniversity}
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
              </div>
            ) : null}

            <div className="flex justify-end gap-3">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Yopish
              </Button>
              {canEdit ? <Button type="submit" disabled={savingUniversity}>Saqlash</Button> : null}
            </div>
          </form>

          <section className="space-y-4 rounded-lg border border-border p-4">
            <div>
              <h3 className="text-sm font-semibold text-foreground">Fakultetlar</h3>
              <p className="text-xs text-muted-foreground">
                Fakultetlar program mapping uchun ishlatiladi.
              </p>
            </div>

            <div className="space-y-3">
              {faculties.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border px-4 py-6 text-sm text-muted-foreground">
                  Hozircha fakultet yo'q.
                </div>
              ) : (
                faculties.map((faculty) => (
                  <div key={faculty.id} className="flex gap-2">
                    <Input
                      value={facultyEdits[faculty.id] ?? faculty.name}
                      onChange={(event) =>
                        setFacultyEdits((current) => ({
                          ...current,
                          [faculty.id]: event.target.value,
                        }))
                      }
                      disabled={!canEdit}
                    />
                    {canEdit ? (
                      <>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={savingFacultyId === faculty.id}
                          onClick={() => handleFacultySave(faculty)}
                        >
                          Saqlash
                        </Button>
                        {canDelete ? (
                          <Button
                            type="button"
                            variant="ghost"
                            className="text-destructive hover:text-destructive"
                            disabled={deletingFacultyId === faculty.id}
                            onClick={() => handleFacultyDelete(faculty.id)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        ) : null}
                      </>
                    ) : null}
                  </div>
                ))
              )}
            </div>

            {canEdit ? (
              <div className="flex gap-2 border-t border-border pt-4">
                <Input
                  value={newFacultyName}
                  onChange={(event) => setNewFacultyName(event.target.value)}
                  placeholder="Yangi fakultet nomi"
                />
                <Button type="button" disabled={addingFaculty} onClick={handleAddFacultyClick}>
                  <Plus className="mr-2 h-4 w-4" />
                  Qo'shish
                </Button>
              </div>
            ) : null}
          </section>

          <section className="space-y-4 rounded-lg border border-border p-4">
            <div>
              <h3 className="text-sm font-semibold text-foreground">Dasturlar</h3>
              <p className="text-xs text-muted-foreground">
                Har bir dastur alohida saqlanadi va fakultetga biriktirilishi mumkin.
              </p>
            </div>

            <div className="space-y-4">
              {university.programs.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border px-4 py-6 text-sm text-muted-foreground">
                  Hozircha dastur yo'q.
                </div>
              ) : (
                university.programs.map((program) => {
                  const draft = programEdits[program.id] ?? createProgramDraft(program)

                  return (
                    <div key={program.id} className="space-y-4 rounded-lg border border-border p-4">
                      <div className="grid gap-4 md:grid-cols-2">
                        <div className="space-y-2">
                          <Label>Dastur nomi</Label>
                          <Input
                            value={draft.name}
                            onChange={(event) =>
                              setProgramEdits((current) => ({
                                ...current,
                                [program.id]: { ...draft, name: event.target.value },
                              }))
                            }
                            disabled={!canEdit}
                          />
                        </div>
                        <div className="space-y-2">
                          <Label>Fakultet</Label>
                          <Select
                            value={draft.facultyId || '__none__'}
                            onValueChange={(value) =>
                              setProgramEdits((current) => ({
                                ...current,
                                [program.id]: {
                                  ...draft,
                                  facultyId: value === '__none__' ? null : value,
                                },
                              }))
                            }
                            disabled={!canEdit}
                          >
                            <SelectTrigger>
                              <SelectValue placeholder="Bog'lanmagan" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="__none__">Bog'lanmagan</SelectItem>
                              {facultyOptions.map((facultyOption) => (
                                <SelectItem key={facultyOption.id} value={facultyOption.id}>
                                  {facultyOption.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-2">
                          <Label>Daraja</Label>
                          <Select
                            value={String(draft.degree)}
                            onValueChange={(value) =>
                              setProgramEdits((current) => ({
                                ...current,
                                [program.id]: { ...draft, degree: value },
                              }))
                            }
                            disabled={!canEdit}
                          >
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {resolvedDegreeOptions.map((option) => (
                                <SelectItem key={option.id} value={option.name}>
                                  {option.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-2">
                          <Label>Til</Label>
                          <Input
                            value={draft.language}
                            onChange={(event) =>
                              setProgramEdits((current) => ({
                                ...current,
                                [program.id]: { ...draft, language: event.target.value },
                              }))
                            }
                            disabled={!canEdit}
                          />
                        </div>
                        <div className="space-y-2">
                          <Label>Davomiyligi (yil)</Label>
                          <Input
                            type="number"
                            min={1}
                            max={10}
                            value={draft.durationYears}
                            onChange={(event) =>
                              setProgramEdits((current) => ({
                                ...current,
                                [program.id]: {
                                  ...draft,
                                  durationYears: Number(event.target.value) || 4,
                                },
                              }))
                            }
                            disabled={!canEdit}
                          />
                        </div>
                        <div className="space-y-2">
                          <Label>To'lov / valyuta</Label>
                          <div className="flex min-w-0">
                            <Input
                              type="number"
                              min={0}
                              value={draft.tuitionFee ?? ''}
                              onChange={(event) =>
                                setProgramEdits((current) => ({
                                  ...current,
                                  [program.id]: {
                                    ...draft,
                                    tuitionFee: event.target.value ? Number(event.target.value) : null,
                                  },
                                }))
                              }
                              disabled={!canEdit}
                              className="min-w-0 flex-1 rounded-r-none border-r-0"
                            />
                            <Select
                              value={draft.currency}
                              onValueChange={(value) =>
                                setProgramEdits((current) => ({
                                  ...current,
                                  [program.id]: { ...draft, currency: value },
                                }))
                              }
                              disabled={!canEdit}
                            >
                              <SelectTrigger className="w-24 shrink-0 rounded-l-none">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {CURRENCY_OPTIONS.map((currencyOption) => (
                                  <SelectItem key={currencyOption} value={currencyOption}>
                                    {currencyOption}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        </div>
                        <div className="flex items-center justify-between rounded-lg border border-border px-4 py-3 md:col-span-2">
                          <div className="space-y-1">
                            <p className="text-sm font-medium text-foreground">Faol dastur</p>
                            <p className="text-xs text-muted-foreground">
                              Faol bo'lmagan dastur yangi arizalarda tanlanmaydi.
                            </p>
                          </div>
                          <Switch
                            checked={draft.isActive}
                            onCheckedChange={(checked) =>
                              setProgramEdits((current) => ({
                                ...current,
                                [program.id]: { ...draft, isActive: checked },
                              }))
                            }
                            disabled={!canEdit}
                          />
                        </div>
                        <div className="space-y-2 md:col-span-2">
                          <Label>Tavsif</Label>
                          <Textarea
                            value={draft.description ?? ''}
                            onChange={(event) =>
                              setProgramEdits((current) => ({
                                ...current,
                                [program.id]: { ...draft, description: event.target.value },
                              }))
                            }
                            disabled={!canEdit}
                            rows={3}
                          />
                        </div>
                        <div className="space-y-2 md:col-span-2">
                          <Label>Talablar</Label>
                          <Textarea
                            value={draft.requirements ?? ''}
                            onChange={(event) =>
                              setProgramEdits((current) => ({
                                ...current,
                                [program.id]: { ...draft, requirements: event.target.value },
                              }))
                            }
                            disabled={!canEdit}
                            rows={3}
                          />
                        </div>
                      </div>

                      {canEdit ? (
                        <div className="flex justify-end gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            disabled={savingProgramId === program.id}
                            onClick={() => handleProgramSave(program)}
                          >
                            Saqlash
                          </Button>
                          {canDelete ? (
                            <Button
                              type="button"
                              variant="ghost"
                              className="text-destructive hover:text-destructive"
                              disabled={deletingProgramId === program.id}
                              onClick={() => handleProgramDelete(program.id)}
                            >
                              <Trash2 className="mr-2 h-4 w-4" />
                              O'chirish
                            </Button>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  )
                })
              )}
            </div>

            {canEdit ? (
              <div className="space-y-4 border-t border-border pt-4">
                <div>
                  <h4 className="text-sm font-medium text-foreground">Yangi dastur</h4>
                  <p className="text-xs text-muted-foreground">
                    Quyidagi forma orqali yangi dastur qo'shing.
                  </p>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label>Dastur nomi</Label>
                    <Input
                      value={newProgram.name}
                      onChange={(event) =>
                        setNewProgram((current) => ({ ...current, name: event.target.value }))
                      }
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Fakultet</Label>
                    <Select
                      value={newProgram.facultyId || '__none__'}
                      onValueChange={(value) =>
                        setNewProgram((current) => ({
                          ...current,
                          facultyId: value === '__none__' ? null : value,
                        }))
                      }
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Bog'lanmagan" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">Bog'lanmagan</SelectItem>
                        {facultyOptions.map((facultyOption) => (
                          <SelectItem key={facultyOption.id} value={facultyOption.id}>
                            {facultyOption.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>Daraja</Label>
                    <Select
                      value={String(newProgram.degree)}
                      onValueChange={(value) =>
                        setNewProgram((current) => ({ ...current, degree: value }))
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {resolvedDegreeOptions.map((option) => (
                          <SelectItem key={option.id} value={option.name}>
                            {option.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>Til</Label>
                    <Input
                      value={newProgram.language}
                      onChange={(event) =>
                        setNewProgram((current) => ({ ...current, language: event.target.value }))
                      }
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Davomiyligi (yil)</Label>
                    <Input
                      type="number"
                      min={1}
                      max={10}
                      value={newProgram.durationYears}
                      onChange={(event) =>
                        setNewProgram((current) => ({
                          ...current,
                          durationYears: Number(event.target.value) || 4,
                        }))
                      }
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>To'lov / valyuta</Label>
                    <div className="flex min-w-0">
                      <Input
                        type="number"
                        min={0}
                        value={newProgram.tuitionFee ?? ''}
                        onChange={(event) =>
                          setNewProgram((current) => ({
                            ...current,
                            tuitionFee: event.target.value ? Number(event.target.value) : null,
                          }))
                        }
                        className="min-w-0 flex-1 rounded-r-none border-r-0"
                      />
                      <Select
                        value={newProgram.currency}
                        onValueChange={(value) =>
                          setNewProgram((current) => ({ ...current, currency: value }))
                        }
                      >
                        <SelectTrigger className="w-24 shrink-0 rounded-l-none">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {CURRENCY_OPTIONS.map((currencyOption) => (
                            <SelectItem key={currencyOption} value={currencyOption}>
                              {currencyOption}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="flex items-center justify-between rounded-lg border border-border px-4 py-3 md:col-span-2">
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-foreground">Faol dastur</p>
                      <p className="text-xs text-muted-foreground">
                        Faol bo'lmagan dastur yangi arizalarda tanlanmaydi.
                      </p>
                    </div>
                    <Switch
                      checked={newProgram.isActive}
                      onCheckedChange={(checked) =>
                        setNewProgram((current) => ({ ...current, isActive: checked }))
                      }
                    />
                  </div>
                  <div className="space-y-2 md:col-span-2">
                    <Label>Tavsif</Label>
                    <Textarea
                      value={newProgram.description ?? ''}
                      onChange={(event) =>
                        setNewProgram((current) => ({ ...current, description: event.target.value }))
                      }
                      rows={3}
                    />
                  </div>
                  <div className="space-y-2 md:col-span-2">
                    <Label>Talablar</Label>
                    <Textarea
                      value={newProgram.requirements ?? ''}
                      onChange={(event) =>
                        setNewProgram((current) => ({ ...current, requirements: event.target.value }))
                      }
                      rows={3}
                    />
                  </div>
                </div>

                <div className="flex justify-end">
                  <Button type="button" disabled={addingProgram} onClick={handleAddProgramClick}>
                    <Plus className="mr-2 h-4 w-4" />
                    Dastur qo'shish
                  </Button>
                </div>
              </div>
            ) : null}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  )
}
