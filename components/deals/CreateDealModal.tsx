'use client'

import React, { useEffect, useState } from 'react'
import * as Sentry from '@sentry/nextjs'
import { toast } from 'sonner'
import { X, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { ContactPicker } from '@/components/ui/ContactPicker'
import { Input } from '@/components/ui/input'
import { MemberPicker } from '@/components/ui/MemberPicker'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { CustomFieldInput } from './components/CustomFieldInput'
import { useCreateDealForm } from './hooks/useCreateDealForm'
import type { EditableCustomFieldValue } from './types'
import { api, ApiError } from '@/lib/client/api'
import { useWorkspaceSettings } from '@/lib/client/hooks/use-workspace-settings'
import type { DealCreateInput } from '@/lib/validations/schemas'
import {
  buildCustomFieldPayload,
  getMissingRequiredCustomFields,
} from '@/lib/client/custom-fields'
import { parseMoneyInputToCents } from './utils/formatters'
import {
  VALIDATION_STAGE_REQUIRED,
  VALIDATION_TITLE_REQUIRED,
  VALIDATION_VALUE_NON_NEGATIVE,
  TITLE_NEW_DEAL,
  LABEL_DEAL_NAME,
  PLACEHOLDER_DEAL_NAME,
  LABEL_CONTACT_NAME,
  PLACEHOLDER_CONTACT_NAME,
  LABEL_VALUE,
  LABEL_CURRENCY,
  LABEL_STAGE,
  LABEL_CUSTOM_FIELDS,
  LABEL_CANCEL,
  DEAL_ERROR_TEXT,
  ERROR_CREATE_DEAL,
  SUCCESS_DEAL_CREATED,
  ARIA_CLOSE,
  LABEL_CREATE,
} from './constants'
import { CURRENCY_SELECT_OPTIONS } from '@/lib/currency'

interface Stage {
  id: string
  title?: string
  name?: string
}

interface CreateDealModalProps {
  pipelineId: string
  stages: Stage[]
  initialStageId?: string | null
  /** Boshqa xodimga bitim ochish huquqi (deals:edit_all). Bo'lmasa server bitimni faqat o'ziga biriktiradi */
  canAssignOwner: boolean
  onClose: () => void
  onCreated: () => void
}

export function CreateDealModal({
  initialStageId,
  canAssignOwner,
  pipelineId,
  stages,
  onClose,
  onCreated,
}: CreateDealModalProps) {
  const { settings: workspaceSettings, isEnabled } = useWorkspaceSettings()
  const educationEnabled = isEnabled('education')
  const form = useCreateDealForm({
    educationEnabled,
    defaultCurrency: workspaceSettings?.defaultCurrency,
  })
  const { stageId, setStageId } = form
  const [owner, setOwner] = useState<{ id: string; name: string | null } | null>(null)
  const presetStage = initialStageId
    ? stages.find((stage) => stage.id === initialStageId) ?? null
    : null

  useEffect(() => {
    if (presetStage?.id && stageId !== presetStage.id) {
      setStageId(presetStage.id)
      return
    }

    if (stages[0]?.id && !stageId) {
      setStageId(stages[0].id)
    }
  }, [presetStage?.id, setStageId, stageId, stages])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (form.uploading) return
    if (!form.stageId) {
      toast.error(VALIDATION_STAGE_REQUIRED)
      return
    }
    const title = form.title.trim()
    if (!title) {
      toast.error(VALIDATION_TITLE_REQUIRED)
      return
    }

    const scopedCustomValues = Object.fromEntries(
      Object.entries(form.customFieldValues).filter(([fieldId]) =>
        form.customFields.some((field) => field.id === fieldId)
      )
    )
    const missingRequiredFields = getMissingRequiredCustomFields(
      form.customFields,
      scopedCustomValues
    )
    if (missingRequiredFields.length > 0) {
      toast.error(`Majburiy maydonlar to'ldirilmagan: ${missingRequiredFields.join(', ')}`)
      return
    }

    // Pul qiymati har doim butun cents bo'lishi kerak; manfiy qiymat qabul qilinmaydi.
    const valueCents = parseMoneyInputToCents(form.value)
    if (valueCents === null) {
      toast.error(VALIDATION_VALUE_NON_NEGATIVE)
      return
    }

    form.setLoading(true)
    try {
      const payload: DealCreateInput = {
        title,
        pipelineId,
        stageId: form.stageId,
        ...(form.contact?.id
          ? { contactId: form.contact.id }
          : form.contact?.name?.trim()
            ? { contactName: form.contact.name.trim() }
            : {}),
        ...(form.ownerId ? { ownerId: form.ownerId } : {}),
        valueCents,
        currency: form.currency,
        serviceTypeId: form.serviceTypeId || null,
        // Ta'lim moduli o'chirilgan bo'lsa universitet/fakultet/dastur umuman yuborilmaydi.
        ...(educationEnabled
          ? {
              universityId: form.isUniversityServiceType ? form.universityId || null : null,
              facultyId: form.isUniversityServiceType ? form.facultyId || null : null,
              programId: form.isUniversityServiceType ? form.programId || null : null,
            }
          : {}),
        customFields: buildCustomFieldPayload(scopedCustomValues, form.customFields),
      }
      await api.deals.create(payload)

      toast.success(SUCCESS_DEAL_CREATED)
      await onCreated()
      onClose()
    } catch (err) {
      Sentry.captureException(err, {
        tags: { component: 'CreateDealModal', action: 'create-deal' },
        extra: { title: form.title, pipelineId, stageId: form.stageId },
      })
      toast.error(
        err instanceof ApiError && err.status < 500 ? DEAL_ERROR_TEXT[err.message] ?? err.message : ERROR_CREATE_DEAL
      )
    } finally {
      form.setLoading(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent showCloseButton={false} className="max-w-xl overflow-hidden rounded-xl border-border/80 p-0 shadow-xl">
        <DialogHeader className="border-b border-border/70 px-6 py-5">
          <div className="flex items-center justify-between gap-3">
            <DialogTitle className="text-lg font-bold text-neutral-950 dark:text-neutral-50">
              {TITLE_NEW_DEAL}
            </DialogTitle>
            <Button variant="ghost" size="icon" onClick={onClose} aria-label={ARIA_CLOSE}>
              <X size={20} />
            </Button>
          </div>
        </DialogHeader>

        <ScrollArea className="max-h-[calc(90vh-88px)]">
          <form onSubmit={handleSubmit} className="space-y-4 p-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label htmlFor="deal-title" className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase">
                {LABEL_DEAL_NAME}
                <span className="ml-1 text-destructive">*</span>
              </label>
              <Input
                id="deal-title"
                aria-required="true"
                maxLength={255}
                placeholder={PLACEHOLDER_DEAL_NAME}
                value={form.title}
                onChange={(e) => form.setTitle(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <label htmlFor="deal-contact-name" className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase">{LABEL_CONTACT_NAME}</label>
              <ContactPicker
                id="deal-contact-name"
                allowNew
                placeholder={PLACEHOLDER_CONTACT_NAME}
                value={form.contact}
                onChange={form.setContact}
              />
              <p aria-live="polite" className="text-xs text-neutral-500 dark:text-neutral-400">
                {form.contact
                  ? form.contact.id
                    ? 'Bazadagi mijoz tanlandi.'
                    : "Yangi mijoz yaratiladi. Bazada bo'lsa, ro'yxatdan tanlang."
                  : null}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label htmlFor="deal-service-type" className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase">Xizmat yo'nalishi</label>
              <Select value={form.serviceTypeId || undefined} onValueChange={form.setServiceTypeId}>
                <SelectTrigger id="deal-service-type" className="h-10" aria-label="Xizmat yo'nalishi">
                  <SelectValue placeholder="Yo'nalishni tanlang" />
                </SelectTrigger>
                <SelectContent>
                  {form.serviceTypes.map((serviceType) => (
                    <SelectItem key={serviceType.id} value={serviceType.id}>
                      {serviceType.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <label htmlFor="deal-value" className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase">{LABEL_VALUE} / {LABEL_CURRENCY.toLowerCase()}</label>
              <div className="flex">
                <Input
                  id="deal-value"
                  // type="number" emas: brauzer vergulni indamay tashlab, 1000,50 ni 100050 qilib yuboradi
                  type="text"
                  inputMode="decimal"
                  aria-label={LABEL_VALUE}
                  placeholder="0.00"
                  value={form.value}
                  onChange={(e) => form.setValue(e.target.value)}
                  className="h-9 rounded-r-none border-r-0"
                />
                <Select value={form.currency} onValueChange={form.setCurrency}>
                  <SelectTrigger className="w-28 shrink-0 rounded-l-none" aria-label={LABEL_CURRENCY}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CURRENCY_SELECT_OPTIONS.map(c => (
                      <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          {educationEnabled && form.isUniversityServiceType ? (
            <div className="space-y-3 rounded-md border border-border p-3">
              <p className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase">Universitet tanlovi</p>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2 col-span-2">
                  <label htmlFor="deal-university" className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase">Universitet</label>
                  <Select value={form.universityId || undefined} onValueChange={form.setUniversityId}>
                    <SelectTrigger id="deal-university" className="h-10" aria-label="Universitet">
                      <SelectValue placeholder="Universitetni tanlang" />
                    </SelectTrigger>
                    <SelectContent>
                      {form.universities.map((university) => (
                        <SelectItem key={university.id} value={university.id}>
                          {university.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <label htmlFor="deal-faculty" className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase">Fakultet</label>
                  <Select
                    value={form.facultyId || undefined}
                    onValueChange={(value) => {
                      form.setFacultyId(value)
                      form.setProgramId('')
                    }}
                    disabled={!form.universityId}
                  >
                    <SelectTrigger id="deal-faculty" className="h-10" aria-label="Fakultet">
                      <SelectValue placeholder="Fakultet" />
                    </SelectTrigger>
                    <SelectContent>
                      {form.faculties.map((faculty) => (
                        <SelectItem key={faculty.id} value={faculty.id}>
                          {faculty.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <label htmlFor="deal-degree" className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase">Daraja</label>
                  <Select
                    value={form.programDegree || undefined}
                    onValueChange={form.setProgramDegree}
                    disabled={!form.universityId}
                  >
                    <SelectTrigger id="deal-degree" className="h-10" aria-label="Daraja">
                      <SelectValue placeholder="Daraja" />
                    </SelectTrigger>
                    <SelectContent>
                      {form.programDegreeOptions.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2 col-span-2">
                  <label htmlFor="deal-program" className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase">Dastur</label>
                  <Select
                    value={form.programId || undefined}
                    onValueChange={form.setProgramId}
                    disabled={!form.universityId || form.programsByDegree.length === 0}
                  >
                    <SelectTrigger id="deal-program" className="h-10" aria-label="Dastur">
                      <SelectValue placeholder="Dastur" />
                    </SelectTrigger>
                    <SelectContent>
                      {form.programsByDegree.map((program) => (
                        <SelectItem key={program.id} value={program.id}>
                          {program.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
          ) : null}

          {!presetStage ? (
            <div className="space-y-2">
              <label htmlFor="deal-stage" className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase">{LABEL_STAGE}</label>
              <Select value={form.stageId} onValueChange={form.setStageId}>
                <SelectTrigger id="deal-stage" className="h-10" aria-label={LABEL_STAGE}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {stages.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.title || s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          <div className="space-y-2">
            <label htmlFor="deal-owner" className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase">Mas'ul xodim</label>
            {canAssignOwner ? (
              <MemberPicker
                id="deal-owner"
                value={owner}
                onChange={(member) => {
                  setOwner(member)
                  form.setOwnerId(member?.id || '')
                }}
                placeholder="Bo'sh qoldirilsa joriy foydalanuvchi tanlanadi"
                purpose="deal_owner"
              />
            ) : (
              <p className="text-sm text-neutral-500 dark:text-neutral-400">Bitim sizga biriktiriladi.</p>
            )}
          </div>

          {form.customFields.length > 0 && (
            <div className="space-y-3 pt-2 border-t border-border">
              <p className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase">{LABEL_CUSTOM_FIELDS}</p>
              <div className="grid grid-cols-2 gap-3">
                {form.customFields.map((field) => (
                  <div key={field.id} className="space-y-1">
                    <label htmlFor={`custom-field-${field.id}`} className="text-xs text-neutral-500 dark:text-neutral-400">
                      {field.label}
                      {field.required ? <span className="ml-1 text-destructive">*</span> : null}
                    </label>
                    <CustomFieldInput
                      id={`custom-field-${field.id}`}
                      field={field}
                      value={form.customFieldValues[field.id] as EditableCustomFieldValue}
                      onChange={(val) => form.setCustomFieldValue(field.id, val)}
                      disabled={form.loading}
                      onUploadingChange={form.handleUploadingChange}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

            <DialogFooter className="border-t border-border/70 px-0 pt-4">
              <Button type="button" variant="outline" onClick={onClose} disabled={form.loading}>
                {LABEL_CANCEL}
              </Button>
              <Button type="submit" disabled={form.loading || form.uploading}>
                {(form.loading || form.uploading) && <Loader2 size={16} className="mr-2 animate-spin" />}
                {LABEL_CREATE}
              </Button>
            </DialogFooter>
          </form>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  )
}
