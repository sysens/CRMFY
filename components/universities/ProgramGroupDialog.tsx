'use client'

import { useMemo, useState } from 'react'

import { CURRENCY_OPTIONS, DEGREE_OPTIONS } from './constants'
import { ProgramDegreeSelect } from './ProgramDegreeSelect'
import { ProgramLanguageSelect } from './ProgramLanguageSelect'
import {
  createEmptyProgramGroup,
  joinProgramLanguages,
  normalizeDegreeSelection,
  parseDurationYears,
  parseTuitionFee,
  sanitizeNumericInput,
  sanitizeDurationInput,
  splitProgramLanguages,
} from './program-group-utils'
import type {
  FacultySelectOption,
  ProgramDegreeOption,
  ProgramGroupDraft,
} from './types'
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
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'

interface ProgramGroupDialogProps {
  open: boolean
  title: string
  description: string
  submitLabel: string
  degreeOptions: ProgramDegreeOption[]
  facultyOptions: FacultySelectOption[]
  initialValue?: ProgramGroupDraft | null
  onCreateProgramDegree: (name: string) => Promise<ProgramDegreeOption | null>
  onUpdateProgramDegree: (id: string, name: string) => Promise<ProgramDegreeOption | null>
  onDeleteProgramDegree: (id: string) => Promise<boolean>
  onOpenChange: (open: boolean) => void
  onSubmit: (value: ProgramGroupDraft) => Promise<boolean>
}

interface ProgramGroupFormState extends ProgramGroupDraft {
  languageValues: string[]
  durationYearsInput: string
  tuitionFeeInput: string
}

function createFormState(
  initialValue: ProgramGroupDraft | null | undefined,
  fallbackDegreeName: string
): ProgramGroupFormState {
  const base = initialValue ?? createEmptyProgramGroup(fallbackDegreeName)

  return {
    ...base,
    degrees: normalizeDegreeSelection(base.degrees, fallbackDegreeName),
    language: joinProgramLanguages(splitProgramLanguages(base.language)),
    languageValues: splitProgramLanguages(base.language),
    hasDiplomaThesis: base.hasDiplomaThesis ?? false,
    durationYearsInput: String(
      typeof base.durationYears === 'number' && Number.isFinite(base.durationYears)
        ? base.durationYears
        : 4
    ),
    tuitionFeeInput: base.tuitionFee === null ? '' : String(base.tuitionFee),
  }
}

export function ProgramGroupDialog({
  open,
  title,
  description,
  submitLabel,
  degreeOptions,
  facultyOptions,
  initialValue,
  onCreateProgramDegree,
  onUpdateProgramDegree,
  onDeleteProgramDegree,
  onOpenChange,
  onSubmit,
}: ProgramGroupDialogProps) {
  const fallbackDegreeName = degreeOptions[0]?.name || DEGREE_OPTIONS[0]?.label || 'Bakalavr'
  const resolvedDegreeOptions = useMemo(
    () =>
      degreeOptions.length > 0
        ? degreeOptions
        : DEGREE_OPTIONS.map((option) => ({
            id: option.value,
            name: option.label,
            order: 0,
          })),
    [degreeOptions]
  )
  return (
    <ProgramGroupDialogContent
      key={`${open ? 'open' : 'closed'}:${initialValue?.id ?? 'new'}:${fallbackDegreeName}`}
      open={open}
      title={title}
      description={description}
      submitLabel={submitLabel}
      degreeOptions={resolvedDegreeOptions}
      facultyOptions={facultyOptions}
      fallbackDegreeName={fallbackDegreeName}
      initialValue={initialValue}
      onCreateProgramDegree={onCreateProgramDegree}
      onUpdateProgramDegree={onUpdateProgramDegree}
      onDeleteProgramDegree={onDeleteProgramDegree}
      onOpenChange={onOpenChange}
      onSubmit={onSubmit}
    />
  )
}

interface ProgramGroupDialogContentProps {
  open: boolean
  title: string
  description: string
  submitLabel: string
  degreeOptions: ProgramDegreeOption[]
  facultyOptions: FacultySelectOption[]
  fallbackDegreeName: string
  initialValue?: ProgramGroupDraft | null
  onCreateProgramDegree: (name: string) => Promise<ProgramDegreeOption | null>
  onUpdateProgramDegree: (id: string, name: string) => Promise<ProgramDegreeOption | null>
  onDeleteProgramDegree: (id: string) => Promise<boolean>
  onOpenChange: (open: boolean) => void
  onSubmit: (value: ProgramGroupDraft) => Promise<boolean>
}

function ProgramGroupDialogContent({
  open,
  title,
  description,
  submitLabel,
  degreeOptions,
  facultyOptions,
  fallbackDegreeName,
  initialValue,
  onCreateProgramDegree,
  onUpdateProgramDegree,
  onDeleteProgramDegree,
  onOpenChange,
  onSubmit,
}: ProgramGroupDialogContentProps) {
  const [formState, setFormState] = useState<ProgramGroupFormState>(() =>
    createFormState(initialValue, fallbackDegreeName)
  )
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setFormError(null)

    const trimmedName = formState.name.trim()
    if (!trimmedName) {
      setFormError('Dastur nomini kiriting')
      return
    }

    const selectedDegrees = normalizeDegreeSelection(formState.degrees, fallbackDegreeName)
    const normalizedLanguage = joinProgramLanguages(formState.languageValues)
    if (normalizedLanguage.length > 120) {
      setFormError("Tanlangan tillar juda uzun. Iltimos, qisqartiring.")
      return
    }

    const facultyLabel =
      facultyOptions.find((option) => option.value === formState.facultyValue)?.label ?? null

    setSubmitting(true)
    const isSuccessful = await onSubmit({
      id: formState.id,
      name: trimmedName,
      facultyValue: formState.facultyValue,
      facultyLabel,
      degrees: selectedDegrees,
      language: normalizedLanguage,
      hasDiplomaThesis: formState.hasDiplomaThesis,
      durationYears: parseDurationYears(formState.durationYearsInput),
      tuitionFee: parseTuitionFee(formState.tuitionFeeInput),
      currency: formState.currency,
      description: formState.description?.trim() || null,
      requirements: formState.requirements?.trim() || null,
      isActive: formState.isActive,
    })
    setSubmitting(false)

    if (isSuccessful && !initialValue?.id) {
      onOpenChange(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88vh] max-w-4xl flex-col overflow-hidden rounded-[2rem] border-border/80 p-0 shadow-xl">
        <DialogHeader className="border-b border-border/70 px-6 py-5">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-hidden">
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
            <div className="space-y-5">
              {formError ? (
                <div className="rounded-2xl border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                  {formError}
                </div>
              ) : null}

              <Card className="rounded-3xl border-border/70 shadow-none">
                <CardHeader>
                  <CardTitle className="text-base">Dastur ma&apos;lumotlari</CardTitle>
                  <CardDescription>
                    Dastur nomi, fakulteti, darajalari va o&apos;qitish tilini belgilang.
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label>Dastur nomi</Label>
                    <Input
                      value={formState.name}
                      onChange={(event) =>
                        setFormState((current) => ({ ...current, name: event.target.value }))
                      }
                      placeholder="Masalan: Computer Engineering"
                    />
                  </div>
                  <div className="min-w-0 space-y-2">
                    <Label>Fakultet</Label>
                    <Select
                      value={formState.facultyValue || '__none__'}
                      onValueChange={(value) =>
                        setFormState((current) => ({
                          ...current,
                          facultyValue: value === '__none__' ? null : value,
                        }))
                      }
                    >
                      <SelectTrigger className="w-full min-w-0 [&>span]:truncate">
                        <SelectValue placeholder="Bog'lanmagan" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">Bog'lanmagan</SelectItem>
                        {facultyOptions.map((facultyOption) => (
                          <SelectItem key={facultyOption.value} value={facultyOption.value}>
                            <span className="block truncate">{facultyOption.label}</span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>Darajalar</Label>
                    <ProgramDegreeSelect
                      multiple
                      options={degreeOptions}
                      value={formState.degrees}
                      onChange={(value) =>
                        setFormState((current) => ({
                          ...current,
                          degrees: normalizeDegreeSelection(value, fallbackDegreeName),
                        }))
                      }
                      onCreateOption={onCreateProgramDegree}
                      onUpdateOption={onUpdateProgramDegree}
                      onDeleteOption={onDeleteProgramDegree}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Til</Label>
                    <ProgramLanguageSelect
                      value={formState.languageValues}
                      onChange={(value) =>
                        setFormState((current) => ({
                          ...current,
                          language: joinProgramLanguages(value),
                          languageValues: value,
                        }))
                      }
                    />
                  </div>
                </CardContent>
              </Card>

              <Card className="rounded-3xl border-border/70 shadow-none">
                <CardHeader>
                  <CardTitle className="text-base">Tijoriy parametrlar</CardTitle>
                  <CardDescription>
                    Davomiylik, kontrakt va dastur holatini shu blokda boshqaring.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="space-y-2">
                      <Label>Davomiyligi (yil)</Label>
                      <Input
                        inputMode="decimal"
                        value={formState.durationYearsInput}
                        onChange={(event) =>
                          setFormState((current) => ({
                            ...current,
                            durationYearsInput: sanitizeDurationInput(event.target.value, 5),
                          }))
                        }
                        placeholder="4"
                      />
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">
                        Nuqta va vergul kiritish mumkin. Masalan: 1.5 yoki 4.5.
                      </p>
                    </div>
                    <div className="space-y-2">
                      <Label>Diplom ishi yoqlanadimi?</Label>
                      <Select
                        value={formState.hasDiplomaThesis ? 'yes' : 'no'}
                        onValueChange={(value) =>
                          setFormState((current) => ({
                            ...current,
                            hasDiplomaThesis: value === 'yes',
                          }))
                        }
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="no">Yo&apos;q</SelectItem>
                          <SelectItem value="yes">Ha</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label>To'lov / valyuta</Label>
                      <div className="flex min-w-0">
                        <Input
                          inputMode="numeric"
                          value={formState.tuitionFeeInput}
                          onChange={(event) =>
                            setFormState((current) => ({
                              ...current,
                              tuitionFeeInput: sanitizeNumericInput(event.target.value, 12),
                            }))
                          }
                          className="min-w-0 flex-1 rounded-r-none border-r-0"
                          placeholder="0"
                        />
                        <Select
                          value={formState.currency}
                          onValueChange={(value) =>
                            setFormState((current) => ({ ...current, currency: value }))
                          }
                        >
                          <SelectTrigger className="w-24 shrink-0 rounded-l-none bg-neutral-50 dark:bg-neutral-950">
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
                  </div>

                  <Separator />

                  <div className="flex items-center justify-between rounded-2xl border border-border px-4 py-3">
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-neutral-950 dark:text-neutral-50">Faol dastur</p>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">
                        Faol bo&apos;lmagan dasturlar yangi arizalarda tanlanmaydi.
                      </p>
                    </div>
                    <Switch
                      checked={formState.isActive}
                      onCheckedChange={(checked) =>
                        setFormState((current) => ({ ...current, isActive: checked }))
                      }
                    />
                  </div>
                </CardContent>
              </Card>

              <Card className="rounded-3xl border-border/70 shadow-none">
                <CardHeader>
                  <CardTitle className="text-base">Qo&apos;shimcha ma&apos;lumot</CardTitle>
                  <CardDescription>
                    Dastur tavsifi va qabul talablari shu yerda saqlanadi.
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-4">
                  <div className="space-y-2">
                    <Label>Tavsif</Label>
                    <Textarea
                      value={formState.description ?? ''}
                      onChange={(event) =>
                        setFormState((current) => ({ ...current, description: event.target.value }))
                      }
                      rows={3}
                      placeholder="Dastur haqida qisqacha ma'lumot"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Talablar</Label>
                    <Textarea
                      value={formState.requirements ?? ''}
                      onChange={(event) =>
                        setFormState((current) => ({ ...current, requirements: event.target.value }))
                      }
                      rows={3}
                      placeholder="Qabul talablari"
                    />
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>

          <div className="flex justify-end gap-3 border-t border-border/70 px-6 py-4">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Bekor qilish
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitLabel}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
