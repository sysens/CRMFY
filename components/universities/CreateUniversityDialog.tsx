'use client'

import { useEffect, useMemo, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'

import {
  buildCustomFieldPayload,
  getMissingRequiredCustomFields,
  type CustomFieldFormValue,
} from '@/lib/client/custom-fields'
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
import { normalizeCurrencyForStorage } from '@/lib/currency'
import type {
  CreateUniversityPayload,
  ProgramDegreeOption,
  UniversityCustomFieldDefinition,
  UniversityProgramDraft,
} from './types'

interface ProgramFormDraft extends UniversityProgramDraft {
  durationYearsInput: string
  tuitionFeeInput: string
}

interface CreateUniversityDialogProps {
  open: boolean
  canCreate: boolean
  degreeOptions: ProgramDegreeOption[]
  customFieldDefinitions: UniversityCustomFieldDefinition[]
  onOpenChange: (open: boolean) => void
  onSubmit: (payload: CreateUniversityPayload) => Promise<boolean>
}

function createEmptyProgram(): ProgramFormDraft {
  return {
    name: '',
    facultyId: null,
    facultyName: null,
    degree: 'Bakalavr',
    language: 'Turkish',
    durationYears: 4,
    durationYearsInput: '4',
    tuitionFee: null,
    tuitionFeeInput: '',
    currency: 'USD',
    description: null,
    requirements: null,
    isActive: true,
  }
}

function sanitizeNumericInput(value: string, maxLength: number): string {
  return value.replace(/\D/g, '').slice(0, maxLength)
}

function parseDurationYears(value: string): number {
  const parsed = Number.parseInt(value, 10)
  if (!Number.isFinite(parsed)) {
    return 4
  }

  return Math.min(10, Math.max(1, parsed))
}

function parseTuitionFee(value: string): number | null {
  const parsedValue = value.trim()
  if (!parsedValue) {
    return null
  }

  const parsed = Number.parseInt(parsedValue, 10)
  if (!Number.isFinite(parsed) || parsed < 0) {
    return null
  }

  return parsed
}

export function CreateUniversityDialog({
  open,
  canCreate,
  degreeOptions,
  customFieldDefinitions,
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
  const [programs, setPrograms] = useState<ProgramFormDraft[]>([
    { ...createEmptyProgram(), degree: fallbackDegreeName },
  ])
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
  const resolvedDegreeOptions = degreeOptions.length > 0
    ? degreeOptions
    : DEGREE_OPTIONS.map((option) => ({
        id: option.value,
        name: option.label,
        order: 0,
      }))

  useEffect(() => {
    setPrograms((current) =>
      current.map((program) => ({
        ...program,
        degree: program.degree || fallbackDegreeName,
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
    setPrograms([{ ...createEmptyProgram(), degree: fallbackDegreeName }])
    setCustomFieldValues({})
    setFormError(null)
  }

  const setFacultyAt = (index: number, value: string) => {
    setFaculties((current) => current.map((faculty, currentIndex) => (
      currentIndex === index ? value : faculty
    )))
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

  const setProgramAt = <K extends keyof ProgramFormDraft>(
    index: number,
    key: K,
    value: ProgramFormDraft[K]
  ) => {
    setPrograms((current) =>
      current.map((program, currentIndex) => (
        currentIndex === index ? { ...program, [key]: value } : program
      ))
    )
  }

  const addProgram = () => {
    setPrograms((current) => [
      ...current,
      {
        ...createEmptyProgram(),
        degree: fallbackDegreeName,
      },
    ])
  }

  const removeProgram = (index: number) => {
    setPrograms((current) => {
      if (current.length === 1) {
        return [{ ...createEmptyProgram(), degree: fallbackDegreeName }]
      }
      return current.filter((_, currentIndex) => currentIndex !== index)
    })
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
      programs: programs
        .filter((program) => program.name.trim())
        .map((program) => {
          const { durationYearsInput, tuitionFeeInput, ...programData } = program

          return {
            ...programData,
            name: program.name.trim(),
            durationYears: parseDurationYears(durationYearsInput),
            tuitionFee: parseTuitionFee(tuitionFeeInput),
            facultyId: null,
            facultyName: program.facultyName?.trim() || null,
            language: program.language.trim() || 'Turkish',
            currency: normalizeCurrencyForStorage(program.currency),
            description: program.description?.trim() || null,
            requirements: program.requirements?.trim() || null,
          }
        }),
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
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-foreground">Dasturlar</h3>
                <p className="text-xs text-muted-foreground">
                  Har bir dastur uchun daraja, fakultet, to'lov va talablarni kiriting.
                </p>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={addProgram}>
                <Plus className="mr-2 h-4 w-4" />
                Dastur qo'shish
              </Button>
            </div>

            <div className="space-y-4">
              {programs.map((program, index) => (
                <div key={`program-${index}`} className="space-y-4 rounded-lg border border-border p-4">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-medium text-foreground">Dastur #{index + 1}</p>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="text-muted-foreground"
                      onClick={() => removeProgram(index)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="space-y-2">
                      <Label>Dastur nomi</Label>
                      <Input
                        value={program.name}
                        onChange={(event) => setProgramAt(index, 'name', event.target.value)}
                        placeholder="Masalan: Computer Engineering"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Fakultet</Label>
                      <Select
                        value={program.facultyName || '__none__'}
                        onValueChange={(value) =>
                          setProgramAt(index, 'facultyName', value === '__none__' ? null : value)
                        }
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Fakultetni tanlang" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none__">Bog'lanmagan</SelectItem>
                          {facultyOptions.map((facultyName) => (
                            <SelectItem key={facultyName} value={facultyName}>
                              {facultyName}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label>Daraja</Label>
                      <Select
                        value={String(program.degree)}
                        onValueChange={(value) => setProgramAt(index, 'degree', value)}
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
                        value={program.language}
                        onChange={(event) => setProgramAt(index, 'language', event.target.value)}
                        placeholder="Turkish"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Davomiyligi (yil)</Label>
                      <Input
                        inputMode="numeric"
                        value={program.durationYearsInput}
                        onChange={(event) =>
                          setProgramAt(
                            index,
                            'durationYearsInput',
                            sanitizeNumericInput(event.target.value, 2)
                          )
                        }
                        placeholder="4"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>To'lov / valyuta</Label>
                      <div className="flex min-w-0">
                        <Input
                          inputMode="numeric"
                          value={program.tuitionFeeInput}
                          onChange={(event) =>
                            setProgramAt(
                              index,
                              'tuitionFeeInput',
                              sanitizeNumericInput(event.target.value, 12)
                            )
                          }
                          className="min-w-0 flex-1 rounded-r-none border-r-0"
                          placeholder="0"
                        />
                        <Select
                          value={program.currency}
                          onValueChange={(value) => setProgramAt(index, 'currency', value)}
                        >
                          <SelectTrigger className="w-24 shrink-0 rounded-l-none bg-background">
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
                          Faol bo'lmagan dasturlar yangi arizalarda tanlanmaydi.
                        </p>
                      </div>
                      <Switch
                        checked={program.isActive}
                        onCheckedChange={(checked) => setProgramAt(index, 'isActive', checked)}
                      />
                    </div>
                    <div className="space-y-2 md:col-span-2">
                      <Label>Tavsif</Label>
                      <Textarea
                        value={program.description ?? ''}
                        onChange={(event) => setProgramAt(index, 'description', event.target.value)}
                        placeholder="Dastur haqida qisqacha ma'lumot"
                        rows={3}
                      />
                    </div>
                    <div className="space-y-2 md:col-span-2">
                      <Label>Talablar</Label>
                      <Textarea
                        value={program.requirements ?? ''}
                        onChange={(event) => setProgramAt(index, 'requirements', event.target.value)}
                        placeholder="Qabul talablari"
                        rows={3}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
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
      </DialogContent>
    </Dialog>
  )
}
