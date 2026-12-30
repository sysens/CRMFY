'use client'

import { useMemo, useState } from 'react'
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
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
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
import { UniversityLogoUploadField } from './UniversityLogoUploadField'
import { UniversityPdfUploadField } from './UniversityPdfUploadField'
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
  UniversityPdfValue,
  UpdateUniversityPayload,
} from './types'

interface EditUniversityDialogProps {
  university: University | null
  canEdit: boolean
  canDelete: boolean
  degreeOptions: ProgramDegreeOption[]
  customFieldDefinitions: UniversityCustomFieldDefinition[]
  onCreateProgramDegree?: (name: string) => Promise<ProgramDegreeOption | null>
  onUpdateProgramDegree?: (id: string, name: string) => Promise<ProgramDegreeOption | null>
  onDeleteProgramDegree?: (id: string) => Promise<boolean>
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
  brochurePdf: UniversityPdfValue | null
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
    brochurePdf: university?.brochurePdfUrl
      ? {
          url: university.brochurePdfUrl,
          fileName: university.brochurePdfFileName ?? 'university-brochure.pdf',
          sizeBytes: university.brochurePdfSizeBytes ?? 0,
        }
      : null,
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
    hasDiplomaThesis: draft.hasDiplomaThesis,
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
  if (!university) {
    return null
  }

  return (
    <EditUniversityDialogContent
      key={university.id}
      university={university}
      canEdit={canEdit}
      canDelete={canDelete}
      degreeOptions={degreeOptions}
      customFieldDefinitions={customFieldDefinitions}
      onCreateProgramDegree={onCreateProgramDegree}
      onUpdateProgramDegree={onUpdateProgramDegree}
      onDeleteProgramDegree={onDeleteProgramDegree}
      onOpenChange={onOpenChange}
      onSubmit={onSubmit}
      onAddFaculty={onAddFaculty}
      onUpdateFaculty={onUpdateFaculty}
      onDeleteFaculty={onDeleteFaculty}
      onCreateProgramGroup={onCreateProgramGroup}
      onUpdateProgramGroup={onUpdateProgramGroup}
      onDeleteProgramGroup={onDeleteProgramGroup}
    />
  )
}

function EditUniversityDialogContent({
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
}: EditUniversityDialogProps & { university: University }) {
  const faculties = useMemo(
    () => (Array.isArray(university.faculties) ? university.faculties : []),
    [university.faculties]
  )
  const universityPrograms = useMemo(
    () => (Array.isArray(university.programs) ? university.programs : []),
    [university.programs]
  )
  const universityCustomFields = useMemo(
    () => (Array.isArray(university.customFields) ? university.customFields : []),
    [university.customFields]
  )
  const resolvedDegreeOptions = useMemo(
    () => (Array.isArray(degreeOptions) ? degreeOptions : []),
    [degreeOptions]
  )
  const resolvedCustomFieldDefinitions = useMemo(
    () => (Array.isArray(customFieldDefinitions) ? customFieldDefinitions : []),
    [customFieldDefinitions]
  )
  const fallbackDegreeName =
    resolvedDegreeOptions[0]?.name || DEGREE_OPTIONS[0]?.label || 'Bakalavr'
  const [formState, setFormState] = useState<UniversityFormState>(getInitialFormState(university))
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, CustomFieldFormValue>>(
    () => parseCustomFieldFormValues(universityCustomFields)
  )
  const [facultyEdits, setFacultyEdits] = useState<Record<string, string>>(
    () => Object.fromEntries(faculties.map((faculty) => [faculty.id, faculty.name]))
  )
  const [newFacultyName, setNewFacultyName] = useState('')
  const [savingUniversity, setSavingUniversity] = useState(false)
  const [savingFacultyId, setSavingFacultyId] = useState<string | null>(null)
  const [deletingFacultyId, setDeletingFacultyId] = useState<string | null>(null)
  const [addingFaculty, setAddingFaculty] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [programDialogOpen, setProgramDialogOpen] = useState(false)
  const [editingProgramId, setEditingProgramId] = useState<string | null>(null)
  const [deletingProgramGroupId, setDeletingProgramGroupId] = useState<string | null>(null)
  const facultyOptions = useMemo<FacultySelectOption[]>(
    () => faculties.map((faculty) => ({ value: faculty.id, label: faculty.name })),
    [faculties]
  )
  const groupedPrograms = useMemo(
    () => groupUniversityPrograms(universityPrograms),
    [universityPrograms]
  )
  // Guruh id'si daraja nomi bo'yicha birinchi qatorniki: daraja nomi o'zgarsa boshqa qatorga o'tadi
  const editingProgram =
    editingProgramId === null
      ? null
      : (groupedPrograms.find((group) =>
          group.sourcePrograms.some((program) => program.id === editingProgramId)
        ) ?? null)

  const handleUniversitySubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setFormError(null)

    if (!formState.name.trim()) {
      setFormError('Universitet nomini kiriting')
      return
    }

    const missingRequiredFields = getMissingRequiredCustomFields(
      resolvedCustomFieldDefinitions,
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
      brochurePdfUrl: formState.brochurePdf?.url ?? null,
      brochurePdfFileName: formState.brochurePdf?.fileName ?? null,
      brochurePdfSizeBytes: formState.brochurePdf?.sizeBytes ?? null,
      description: formState.description.trim() || null,
      isActive: formState.isActive,
      customFields: buildCustomFieldPayload(customFieldValues, resolvedCustomFieldDefinitions),
    }

    setSavingUniversity(true)
    const isSuccessful = await onSubmit(university.id, payload)
    setSavingUniversity(false)

    if (isSuccessful) {
      setFormError(null)
    }
  }

  const handleFacultySave = async (faculty: Faculty) => {
    setFormError(null)
    const nextName = (facultyEdits[faculty.id] ?? faculty.name).trim()
    if (!nextName) {
      setFormError('Fakultet nomini kiriting')
      return
    }
    if (nextName === faculty.name) {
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
    const isSuccessful = editingProgram
      ? await onUpdateProgramGroup(university.id, editingProgram.id, {
          ...toProgramGroupPayload(draft),
          sourceProgramIds: editingProgram.sourcePrograms.map((program) => program.id),
        })
      : await onCreateProgramGroup(university.id, toProgramGroupPayload(draft))

    return isSuccessful
  }

  const handleDeleteProgramGroup = async (programId: string, sourceProgramIds: string[]) => {
    setDeletingProgramGroupId(programId)
    await onDeleteProgramGroup(university.id, programId, sourceProgramIds)
    setDeletingProgramGroupId(null)
  }

  return (
    <Dialog open={Boolean(university)} onOpenChange={(open) => !open && onOpenChange(false)}>
      <DialogContent className="flex h-[88vh] max-h-[88vh] max-w-5xl flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="border-b px-4 py-4 sm:px-5">
          <div className="flex flex-col gap-4 pr-10 lg:flex-row lg:items-start lg:justify-between">
            <div className="space-y-2">
              <DialogTitle className="text-xl">Universitetni tahrirlash</DialogTitle>
              <DialogDescription>
                Universitet kartasi, fakultetlar, dasturlar va universitetga tegishli
                qo&apos;shimcha maydonlarni shu oynada boshqaring.
              </DialogDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              <Badge variant={university.isActive ? 'default' : 'secondary'}>
                {university.isActive ? 'Faol' : 'Faol emas'}
              </Badge>
              <Badge variant="outline">{university.uniqueStudentCount ?? 0} talaba</Badge>
              <Badge variant="outline">{university._count?.applications ?? 0} ariza</Badge>
            </div>
          </div>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="space-y-4 px-2">
            <form id="edit-university-form" onSubmit={handleUniversitySubmit}>
              <Card className="gap-0">
                <CardHeader className="border-b">
                  <CardTitle>Karta va holat</CardTitle>
                  <CardDescription>
                    Universitetning asosiy ma&apos;lumotlari va qo&apos;shimcha maydonlarini yangilang.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4 pt-4">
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
                        // `required` emas: brauzer formani o'zi to'xtatadi va pastdagi o'zbekcha xato chiqmaydi
                        aria-required="true"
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
                    <UniversityLogoUploadField
                      id="edit-university-logo"
                      value={formState.logoUrl}
                      disabled={!canEdit}
                      onChange={(value) =>
                        setFormState((current) => ({ ...current, logoUrl: value }))
                      }
                    />
                    <UniversityPdfUploadField
                      id="edit-university-brochure-pdf"
                      value={formState.brochurePdf}
                      disabled={!canEdit}
                      onChange={(value) =>
                        setFormState((current) => ({ ...current, brochurePdf: value }))
                      }
                    />
                    <div className="space-y-2 md:col-span-2">
                      <Label htmlFor="edit-university-description">Tavsif</Label>
                      <Textarea
                        id="edit-university-description"
                        value={formState.description}
                        onChange={(event) =>
                          setFormState((current) => ({
                            ...current,
                            description: event.target.value,
                          }))
                        }
                        disabled={!canEdit}
                        rows={4}
                      />
                    </div>
                  </div>

                  <div className="flex flex-col gap-4 rounded-xl border bg-neutral-200/20 dark:bg-neutral-800/20 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-neutral-950 dark:text-neutral-50">Faol holat</p>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">
                        Faol bo&apos;lmagan universitet ro&apos;yxatda qoladi, lekin yangi
                        arizalarda tanlanmaydi.
                      </p>
                    </div>
                    <Switch
                      aria-label="Faol holat"
                      checked={formState.isActive}
                      onCheckedChange={(checked) =>
                        setFormState((current) => ({ ...current, isActive: checked }))
                      }
                      disabled={!canEdit}
                    />
                  </div>

                  {resolvedCustomFieldDefinitions.length > 0 ? (
                    <div className="space-y-4 border-t pt-6">
                      <div className="space-y-1">
                        <h3 className="text-sm font-semibold text-neutral-950 dark:text-neutral-50">
                          Universitet maydonlari
                        </h3>
                        <p className="text-sm text-neutral-500 dark:text-neutral-400">
                          &quot;Universitet&quot; yo&apos;nalishi uchun yaratilgan qo&apos;shimcha maydonlar shu
                          yerda saqlanadi.
                        </p>
                      </div>
                      <div className="grid gap-4 md:grid-cols-2">
                        {resolvedCustomFieldDefinitions.map((field) => (
                          <div key={field.id} className="space-y-2">
                            <Label>
                              {field.label}
                              {field.required ? (
                                <span className="ml-1 text-destructive">*</span>
                              ) : null}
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
                </CardContent>
              </Card>
            </form>

            <Card className="gap-0">
              <CardHeader className="border-b">
                <CardTitle>Fakultetlar</CardTitle>
                <CardDescription>Dasturlarni fakultetlarga bog&apos;lash uchun ishlatiladi.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                {faculties.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-border px-4 py-6 text-sm text-neutral-500 dark:text-neutral-400">
                    Hozircha fakultet yo&apos;q.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {faculties.map((faculty) => (
                      <div key={faculty.id} className="flex flex-col gap-2 sm:flex-row">
                        <Input
                          aria-label={`${faculty.name}: fakultet nomi`}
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
                          <div className="flex shrink-0 gap-2">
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
                                aria-label={`${faculty.name}: o'chirish`}
                                disabled={deletingFacultyId === faculty.id}
                                onClick={() => handleFacultyDelete(faculty.id)}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}

                {canEdit ? (
                  <div className="flex flex-col gap-2 border-t pt-4 sm:flex-row">
                    <Input
                      value={newFacultyName}
                      onChange={(event) => setNewFacultyName(event.target.value)}
                      aria-label="Yangi fakultet nomi"
                      placeholder="Yangi fakultet nomi"
                    />
                    <Button type="button" disabled={addingFaculty || !newFacultyName.trim()} onClick={handleAddFacultyClick}>
                      <Plus className="mr-2 h-4 w-4" />
                      Qo&apos;shish
                    </Button>
                  </div>
                ) : null}
              </CardContent>
            </Card>

            <Card className="gap-0">
              <CardHeader className="border-b">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1">
                    <CardTitle>Dasturlar</CardTitle>
                    <CardDescription>
                      Har bir dastur uchun bir nechta daraja tanlash mumkin.
                    </CardDescription>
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
                      Dastur qo&apos;shish
                    </Button>
                  ) : null}
                </div>
              </CardHeader>
              <CardContent className="pt-6 px-2">
                {groupedPrograms.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-border px-4 py-6 text-sm text-neutral-500 dark:text-neutral-400">
                    Hozircha dastur yo&apos;q.
                  </div>
                ) : (
                  <div className="space-y-3 ">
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
              </CardContent>
            </Card>
          </div>
        </div>

        {/* Aylanadigan qismdan tashqarida: pastdagi tugma bosilganda ham ko'rinadi */}
        {formError ? (
          <div role="alert" className="mx-4 my-3 rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive sm:mx-5">
            {formError}
          </div>
        ) : null}

        <DialogFooter className="border-t bg-neutral-50/90 dark:bg-neutral-950/90 px-4 py-3 backdrop-blur supports-[backdrop-filter]:bg-neutral-50 dark:bg-neutral-950/75 sm:px-5">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Yopish
          </Button>
          {canEdit ? (
            <Button form="edit-university-form" type="submit" disabled={savingUniversity}>
              Saqlash
            </Button>
          ) : null}
        </DialogFooter>

        <ProgramGroupDialog
          open={programDialogOpen}
          title={editingProgram ? 'Dasturni tahrirlash' : 'Yangi dastur'}
          description={
            editingProgram
              ? "Dastur maydonlarini va u mavjud bo'lgan darajalarni yangilang."
              : "Yangi dastur qo'shing va u qaysi darajalarda mavjudligini bir martada belgilang."
          }
          submitLabel={editingProgram ? 'Yangilash' : "Dastur qo'shish"}
          degreeOptions={resolvedDegreeOptions}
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
