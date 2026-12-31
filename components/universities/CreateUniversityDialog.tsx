'use client'

import { useMemo, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'

import {
  buildCustomFieldPayload,
  getMissingRequiredCustomFields,
  hasFilledCustomFieldValue,
  type CustomFieldFormValue,
} from '@/lib/client/custom-fields'
import { normalizeCurrencyForStorage } from '@/lib/currency'
import { CustomFieldValueInput } from '@/components/custom-fields/CustomFieldValueInput'
import { useAttemptClose } from '@/components/shared/use-attempt-close'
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
  DialogTrigger,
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
import {
  createEmptyProgramGroup,
  flattenProgramGroupsForCreate,
} from './program-group-utils'
import type {
  CreateUniversityPayload,
  FacultySelectOption,
  ProgramDegreeOption,
  ProgramGroupDraft,
  UniversityCustomFieldDefinition,
  UniversityPdfValue,
} from './types'

interface CreateUniversityDialogProps {
  open: boolean
  canCreate: boolean
  degreeOptions: ProgramDegreeOption[]
  customFieldDefinitions: UniversityCustomFieldDefinition[]
  onCreateProgramDegree?: (name: string) => Promise<ProgramDegreeOption | null>
  onUpdateProgramDegree?: (id: string, name: string) => Promise<ProgramDegreeOption | null>
  onDeleteProgramDegree?: (id: string) => Promise<boolean>
  onOpenChange: (open: boolean) => void
  onSubmit: (payload: CreateUniversityPayload) => Promise<boolean>
}

// Dastur fakultetga id orqali bog'lanadi: nomi keyin o'zgarsa yoki o'chirilsa dasturda ham ko'rinadi
let facultyDraftSequence = 0

function createFacultyDraft() {
  facultyDraftSequence += 1
  return { id: `faculty-${facultyDraftSequence}`, name: '' }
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
  const [brochurePdf, setBrochurePdf] = useState<UniversityPdfValue | null>(null)
  const [description, setDescription] = useState('')
  const [isActive, setIsActive] = useState(true)
  const [faculties, setFaculties] = useState(() => [createFacultyDraft()])
  const [programs, setPrograms] = useState<ProgramGroupDraft[]>([])
  const [programDialogOpen, setProgramDialogOpen] = useState(false)
  const [editingProgramIndex, setEditingProgramIndex] = useState<number | null>(null)
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, CustomFieldFormValue>>(
    {}
  )
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const facultySelectOptions = useMemo<FacultySelectOption[]>(
    () =>
      faculties
        .map((faculty) => ({ value: faculty.id, label: faculty.name.trim() }))
        .filter((option) => option.label),
    [faculties]
  )
  const normalizedPrograms = useMemo(
    () =>
      programs.map((program) => {
        const faculty = facultySelectOptions.find((option) => option.value === program.facultyValue)
        return {
          ...program,
          facultyValue: faculty?.value ?? null,
          facultyLabel: faculty?.label ?? null,
        }
      }),
    [facultySelectOptions, programs]
  )
  const editingProgram =
    editingProgramIndex === null ? null : (normalizedPrograms[editingProgramIndex] ?? null)

  const resetForm = () => {
    setName('')
    setCountry('Turkey')
    setCity('Istanbul')
    setWebsite('')
    setLogoUrl('')
    setBrochurePdf(null)
    setDescription('')
    setIsActive(true)
    setFaculties([createFacultyDraft()])
    setPrograms([])
    setProgramDialogOpen(false)
    setEditingProgramIndex(null)
    setCustomFieldValues({})
    setFormError(null)
  }

  const hasUnsavedChanges =
    [name, website, logoUrl, description, ...faculties.map((faculty) => faculty.name)].some((value) => value.trim()) ||
    country !== 'Turkey' ||
    city !== 'Istanbul' ||
    !isActive ||
    brochurePdf !== null ||
    programs.length > 0 ||
    Object.values(customFieldValues).some(hasFilledCustomFieldValue)

  const attemptClose = useAttemptClose(hasUnsavedChanges, () => {
    resetForm()
    onOpenChange(false)
  })

  const setFacultyName = (id: string, value: string) => {
    setFaculties((current) =>
      current.map((faculty) => (faculty.id === id ? { ...faculty, name: value } : faculty))
    )
  }

  const addFaculty = () => {
    setFaculties((current) => [...current, createFacultyDraft()])
  }

  const removeFaculty = (id: string) => {
    setFaculties((current) => {
      const next = current.filter((faculty) => faculty.id !== id)
      return next.length > 0 ? next : [createFacultyDraft()]
    })
  }

  // Qo'shib qo'yilgan dasturlar darajani nomi bilan saqlaydi, server esa eski nomni rad etadi
  const replaceDraftDegree = (id: string, nextDegrees: string[]) => {
    const previousName = degreeOptions.find((option) => option.id === id)?.name
    setPrograms((current) =>
      current.map((program) => ({
        ...program,
        degrees: program.degrees.flatMap((degree) => (degree === previousName ? nextDegrees : [degree])),
      }))
    )
  }

  const handleUpdateProgramDegree = async (id: string, degreeName: string) => {
    const updated = (await onUpdateProgramDegree?.(id, degreeName)) ?? null
    if (updated) replaceDraftDegree(id, [updated.name])
    return updated
  }

  const handleDeleteProgramDegree = async (id: string) => {
    const isDeleted = (await onDeleteProgramDegree?.(id)) ?? false
    if (isDeleted) replaceDraftDegree(id, [])
    return isDeleted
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

    const programWithoutDegree = normalizedPrograms.find((program) => program.degrees.length === 0)
    if (programWithoutDegree) {
      setFormError(`"${programWithoutDegree.name}" dasturi uchun daraja tanlang`)
      return
    }

    const payload: CreateUniversityPayload = {
      name: trimmedName,
      country: country.trim() || 'Turkey',
      city: city.trim() || 'Istanbul',
      website: website.trim() || null,
      logoUrl: logoUrl.trim() || null,
      brochurePdfUrl: brochurePdf?.url ?? null,
      brochurePdfFileName: brochurePdf?.fileName ?? null,
      brochurePdfSizeBytes: brochurePdf?.sizeBytes ?? null,
      description: description.trim() || null,
      isActive,
      faculties: Array.from(new Set(facultySelectOptions.map((option) => option.label))).map(
        (facultyName) => ({ name: facultyName })
      ),
      programs: flattenProgramGroupsForCreate(normalizedPrograms).map((program) => ({
        ...program,
        currency: normalizeCurrencyForStorage(program.currency),
      })),
      customFields: buildCustomFieldPayload(customFieldValues, customFieldDefinitions),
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
        if (nextOpen) {
          onOpenChange(true)
        } else {
          void attemptClose()
        }
      }}
    >
      <DialogTrigger asChild>
        <Button disabled={!canCreate}>
          <Plus className="mr-2 h-4 w-4" />
          Universitet qo&apos;shish
        </Button>
      </DialogTrigger>
      <DialogContent className="flex h-[88vh] max-h-[88vh] max-w-5xl flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="border-b px-4 py-4 sm:px-5">
          <div className="flex flex-col gap-4 pr-10 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-2">
              <DialogTitle className="text-xl">Yangi universitet</DialogTitle>
              <DialogDescription>
                Universitet kartasi, fakultetlar, dasturlar va universitetga tegishli
                qo&apos;shimcha maydonlarni birga yarating.
              </DialogDescription>
            </div>
            <div className="inline-flex w-fit items-center rounded-full border bg-neutral-200/40 dark:bg-neutral-800/40 px-3 py-1 text-xs font-medium text-neutral-500 dark:text-neutral-400">
              Yangi yozuv
            </div>
          </div>
        </DialogHeader>

        <form
          id="create-university-form"
          onSubmit={handleSubmit}
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="space-y-4 px-4 py-4 sm:px-5">
              <Card className="gap-0">
                <CardHeader className="border-b">
                  <CardTitle>Asosiy ma&apos;lumotlar</CardTitle>
                  <CardDescription>
                    Universitetning asosiy rekvizitlari va umumiy tavsifini kiriting.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4 pt-4">
                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="university-name">Nomi</Label>
                      <Input
                        id="university-name"
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        placeholder="Masalan: Istanbul Aydin University"
                        // `required` emas: brauzer formani o'zi to'xtatadi va pastdagi o'zbekcha xato chiqmaydi
                        aria-required="true"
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
                    <UniversityLogoUploadField
                      id="university-logo"
                      value={logoUrl}
                      onChange={setLogoUrl}
                    />
                    <UniversityPdfUploadField
                      id="university-brochure-pdf"
                      value={brochurePdf}
                      onChange={setBrochurePdf}
                    />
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
                  </div>

                  <div className="flex flex-col gap-4 rounded-xl border bg-neutral-200/20 dark:bg-neutral-800/20 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-neutral-950 dark:text-neutral-50">Faol holat</p>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">
                        Faol bo&apos;lmagan universitet ro&apos;yxatda qoladi, lekin yangi
                        arizalarda tanlanmaydi.
                      </p>
                    </div>
                    <Switch aria-label="Faol holat" checked={isActive} onCheckedChange={setIsActive} />
                  </div>
                </CardContent>
              </Card>

              <Card className="gap-0">
                <CardHeader className="border-b">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="space-y-1">
                      <CardTitle>Fakultetlar</CardTitle>
                      <CardDescription>
                        Dasturlarni fakultetlarga bog&apos;lash uchun ro&apos;yxatni oldindan
                        kiriting.
                      </CardDescription>
                    </div>
                    <Button type="button" variant="outline" size="sm" onClick={addFaculty}>
                      <Plus className="mr-2 h-4 w-4" />
                      Fakultet qo&apos;shish
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 pt-6">
                  {faculties.map((faculty, index) => (
                    <div key={faculty.id} className="flex gap-2">
                      <Input
                        value={faculty.name}
                        onChange={(event) => setFacultyName(faculty.id, event.target.value)}
                        placeholder={`Fakultet ${index + 1} nomi`}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="text-neutral-500 dark:text-neutral-400"
                        aria-label={`Fakultet ${index + 1}: o'chirish`}
                        onClick={() => removeFaculty(faculty.id)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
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
                      Dastur qo&apos;shish
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="pt-6">
                  {normalizedPrograms.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-border px-4 py-10 text-center text-sm text-neutral-500 dark:text-neutral-400">
                      Hozircha dastur qo&apos;shilmagan. Yuqoridagi tugma orqali dastur qo&apos;shing.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {normalizedPrograms.map((program, index) => (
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
                </CardContent>
              </Card>

              {customFieldDefinitions.length > 0 ? (
                <Card className="gap-0">
                  <CardHeader className="border-b">
                    <CardTitle>Universitet maydonlari</CardTitle>
                    <CardDescription>
                      Settingsdagi `Xizmat yo&apos;nalishi = Universitet` va `Tur = Universitet`
                      maydonlari shu yerda chiqadi.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="pt-6">
                    <div className="grid gap-4 md:grid-cols-2">
                      {customFieldDefinitions.map((field) => (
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
                  </CardContent>
                </Card>
              ) : null}
            </div>
          </div>

          {/* Aylanadigan qismdan tashqarida: pastdagi tugma bosilganda ham ko'rinadi */}
          {formError ? (
            <div role="alert" className="mx-4 my-3 rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive sm:mx-5">
              {formError}
            </div>
          ) : null}

          <DialogFooter className="border-t bg-neutral-50/90 dark:bg-neutral-950/90 px-4 py-3 backdrop-blur supports-[backdrop-filter]:bg-neutral-50 dark:bg-neutral-950/75 sm:px-5">
            <Button
              type="button"
              variant="outline"
              onClick={() => void attemptClose()}
            >
              Bekor qilish
            </Button>
            <Button type="submit" disabled={submitting || !canCreate}>
              Saqlash
            </Button>
          </DialogFooter>
        </form>

        <ProgramGroupDialog
          open={programDialogOpen}
          title={editingProgram ? 'Dasturni tahrirlash' : 'Yangi dastur'}
          description={
            editingProgram
              ? "Dastur maydonlarini va u mavjud bo'lgan darajalarni yangilang."
              : "Yangi dastur qo'shing va u qaysi darajalarda mavjudligini bir martada belgilang."
          }
          submitLabel={editingProgram ? 'Yangilash' : "Dastur qo'shish"}
          degreeOptions={degreeOptions}
          facultyOptions={facultySelectOptions}
          initialValue={editingProgram ?? createEmptyProgramGroup(fallbackDegreeName)}
          onCreateProgramDegree={onCreateProgramDegree}
          onUpdateProgramDegree={onUpdateProgramDegree && handleUpdateProgramDegree}
          onDeleteProgramDegree={onDeleteProgramDegree && handleDeleteProgramDegree}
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
