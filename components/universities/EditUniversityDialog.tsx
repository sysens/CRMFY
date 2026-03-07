'use client'

import { useEffect, useMemo, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'

import {
  buildCustomFieldPayload,
  getMissingRequiredCustomFields,
  parseCustomFieldFormValues,
  type CustomFieldFormValue,
} from '@/lib/client/custom-fields'
import { normalizeCurrencyForStorage } from '@/lib/currency'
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
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'

import { DEGREE_OPTIONS } from './constants'
import { ProgramGroupCard } from './ProgramGroupCard'
import { ProgramGroupDialog } from './ProgramGroupDialog'
import { createEmptyProgramGroup, groupUniversityPrograms } from './program-group-utils'
import type {
  Faculty,
  FacultyPayload,
  FacultySelectOption,
  ProgramDegreeOption,
  ProgramGroupDraft,
  ProgramGroupPayload,
  ProgramGroupUpdatePayload,
  University,
  UniversityCustomFieldDefinition,
  UpdateUniversityPayload,
} from './types'

interface EditUniversityDialogProps {
  university: University | null
  canEdit: boolean
  canDelete: boolean
  degreeOptions: ProgramDegreeOption[]
  customFieldDefinitions: UniversityCustomFieldDefinition[]
  onCreateProgramDegree: (name: string) => Promise<ProgramDegreeOption | null>
  onUpdateProgramDegree: (id: string, name: string) => Promise<ProgramDegreeOption | null>
  onDeleteProgramDegree: (id: string) => Promise<boolean>
  onOpenChange: (open: boolean) => void
  onSubmit: (id: string, payload: UpdateUniversityPayload) => Promise<boolean>
  onAddFaculty: (universityId: string, payload: FacultyPayload) => Promise<boolean>
  onUpdateFaculty: (
    universityId: string,
    facultyId: string,
    payload: FacultyPayload
  ) => Promise<boolean>
  onDeleteFaculty: (universityId: string, facultyId: string) => Promise<boolean>
  onCreateProgramGroup: (universityId: string, payload: ProgramGroupPayload) => Promise<boolean>
  onUpdateProgramGroup: (
    universityId: string,
    representativeProgramId: string,
    payload: ProgramGroupUpdatePayload
  ) => Promise<boolean>
  onDeleteProgramGroup: (
    universityId: string,
    representativeProgramId: string,
    sourceProgramIds: string[]
  ) => Promise<boolean>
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

function toProgramGroupPayload(draft: ProgramGroupDraft): ProgramGroupPayload {
  return {
    name: draft.name.trim(),
    facultyId: draft.facultyValue,
    degrees: draft.degrees,
    language: draft.language.trim() || 'Turkish',
    durationYears: draft.durationYears,
    tuitionFee: draft.tuitionFee ?? null,
    currency: normalizeCurrencyForStorage(draft.currency),
    description: draft.description?.trim() || null,
    requirements: draft.requirements?.trim() || null,
    isActive: draft.isActive,
  }
}

export function EditUniversityDialog({
  university,
  canEdit,
  canDelete,
  degreeOptions,
  customFieldDefinitions,
  onCreateProgramDegree,
  onUpdateProgramDegree,
  onDeleteProgramDegree,
  onOpenChange,
  onSubmit,
  onAddFaculty,
  onUpdateFaculty,
  onDeleteFaculty,
  onCreateProgramGroup,
  onUpdateProgramGroup,
  onDeleteProgramGroup,
}: EditUniversityDialogProps) {
  const fallbackDegreeName = degreeOptions[0]?.name || DEGREE_OPTIONS[0]?.label || 'Bakalavr'
  const [formState, setFormState] = useState<UniversityFormState>(getInitialFormState(university))
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, CustomFieldFormValue>>(
    {}
  )
  const [facultyEdits, setFacultyEdits] = useState<Record<string, string>>({})
  const [newFacultyName, setNewFacultyName] = useState('')
  const [savingUniversity, setSavingUniversity] = useState(false)
  const [savingFacultyId, setSavingFacultyId] = useState<string | null>(null)
  const [deletingFacultyId, setDeletingFacultyId] = useState<string | null>(null)
  const [addingFaculty, setAddingFaculty] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [programDialogOpen, setProgramDialogOpen] = useState(false)
  const [editingProgramId, setEditingProgramId] = useState<string | null>(null)
  const [savingProgramGroup, setSavingProgramGroup] = useState(false)
  const [deletingProgramGroupId, setDeletingProgramGroupId] = useState<string | null>(null)

  useEffect(() => {
    setFormState(getInitialFormState(university))
    setCustomFieldValues(parseCustomFieldFormValues(university?.customFields))
    setFacultyEdits(
      Object.fromEntries((university?.faculties ?? []).map((faculty) => [faculty.id, faculty.name]))
    )
    setNewFacultyName('')
    setFormError(null)
    setProgramDialogOpen(false)
    setEditingProgramId(null)
  }, [university])

  const faculties = university?.faculties ?? []
  const facultyOptions = useMemo<FacultySelectOption[]>(
    () => faculties.map((faculty) => ({ value: faculty.id, label: faculty.name })),
    [faculties]
  )
  const groupedPrograms = useMemo(
    () => groupUniversityPrograms(university?.programs ?? []),
    [university?.programs]
  )
  const editingProgram =
    editingProgramId === null
      ? null
      : (groupedPrograms.find((program) => program.id === editingProgramId) ?? null)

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

  const handleProgramGroupSubmit = async (draft: ProgramGroupDraft) => {
    setSavingProgramGroup(true)

    const isSuccessful = editingProgram
      ? await onUpdateProgramGroup(university.id, editingProgram.id, {
          ...toProgramGroupPayload(draft),
          sourceProgramIds: editingProgram.sourcePrograms.map((program) => program.id),
        })
      : await onCreateProgramGroup(university.id, toProgramGroupPayload(draft))

    setSavingProgramGroup(false)

    if (isSuccessful) {
      setEditingProgramId(null)
    }

    return isSuccessful
  }

  const handleDeleteProgramGroup = async (programId: string, sourceProgramIds: string[]) => {
    setDeletingProgramGroupId(programId)
    await onDeleteProgramGroup(university.id, programId, sourceProgramIds)
    setDeletingProgramGroupId(null)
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
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h3 className="text-sm font-semibold text-foreground">Dasturlar</h3>
                <p className="text-xs text-muted-foreground">
                  Bir xil dastur bir nechta darajaga biriktirilishi mumkin; edit oynada ular grouped ko'rinishda boshqariladi.
                </p>
              </div>
              {canEdit ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setEditingProgramId(null)
                    setProgramDialogOpen(true)
                  }}
                >
                  <Plus className="mr-2 h-4 w-4" />
                  Dastur qo'shish
                </Button>
              ) : null}
            </div>

            {groupedPrograms.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border px-4 py-6 text-sm text-muted-foreground">
                Hozircha dastur yo'q.
              </div>
            ) : (
              <div className="space-y-3">
                {groupedPrograms.map((program) => (
                  <ProgramGroupCard
                    key={program.id}
                    program={program}
                    onEdit={
                      canEdit
                        ? () => {
                            setEditingProgramId(program.id)
                            setProgramDialogOpen(true)
                          }
                        : undefined
                    }
                    onDelete={
                      canDelete
                        ? () =>
                            void handleDeleteProgramGroup(
                              program.id,
                              program.sourcePrograms.map((item) => item.id)
                            )
                        : undefined
                    }
                    deleteDisabled={deletingProgramGroupId === program.id}
                  />
                ))}
              </div>
            )}
          </section>
        </div>

        <ProgramGroupDialog
          open={programDialogOpen}
          title={editingProgram ? 'Dasturni tahrirlash' : 'Yangi dastur'}
          description={
            editingProgram
              ? "Dastur maydonlarini yangilang. Tanlangan darajalar alohida program row'lar sifatida transaction bilan sync qilinadi."
              : "Yangi dastur qo'shing va u qaysi darajalarda mavjudligini bir martada belgilang."
          }
          submitLabel={editingProgram ? 'Yangilash' : "Dastur qo'shish"}
          degreeOptions={degreeOptions}
          facultyOptions={facultyOptions}
          initialValue={editingProgram ?? createEmptyProgramGroup(fallbackDegreeName)}
          onCreateProgramDegree={onCreateProgramDegree}
          onUpdateProgramDegree={onUpdateProgramDegree}
          onDeleteProgramDegree={onDeleteProgramDegree}
          onOpenChange={(nextOpen) => {
            setProgramDialogOpen(nextOpen)
            if (!nextOpen) {
              setEditingProgramId(null)
            }
          }}
          onSubmit={handleProgramGroupSubmit}
        />
      </DialogContent>
    </Dialog>
  )
}
