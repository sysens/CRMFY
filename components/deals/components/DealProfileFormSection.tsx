'use client'

import type { ReactNode } from 'react'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { currencyToSelectValue } from '@/lib/currency'
import type { Deal, DealEditForm, Stage } from '../types'
import { formatCurrency, formatDate } from '../utils/formatters'

interface DealProfileFormSectionProps {
  deal: Deal
  editForm: DealEditForm
  isEditing: boolean
  saving: boolean
  stages: Stage[]
  onEditFormChange: (form: Partial<DealEditForm>) => void
}

interface ContactNameParts {
  firstName: string
  lastName: string
}

export function DealProfileFormSection({
  deal,
  editForm,
  isEditing,
  saving,
  stages,
  onEditFormChange,
}: DealProfileFormSectionProps) {
  const nameParts = getContactNameParts(deal)
  const stageName = deal.stage?.name || 'Bosqich belgilanmagan'

  return (
    <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <DealFormField label="Bitim nomi">
        {isEditing ? (
          <Input
            value={editForm.title}
            onChange={(event) => onEditFormChange({ title: event.target.value })}
            disabled={saving}
            className={fieldClassName}
            aria-label="Bitim nomi"
          />
        ) : (
          <ReadOnlyInput value={deal.title} />
        )}
      </DealFormField>

      <DealFormField label="Yaratilgan sana">
        <ReadOnlyInput value={formatDate(deal.createdAt)} />
      </DealFormField>

      <DealFormField label="Ism">
        <ReadOnlyInput value={nameParts.firstName} placeholder="Ism mavjud emas" />
      </DealFormField>

      <DealFormField label="Familiya">
        <ReadOnlyInput value={nameParts.lastName} placeholder="Familiya mavjud emas" />
      </DealFormField>

      <DealFormField label="Bosqich">
        {isEditing ? (
          <Select
            value={editForm.stageId}
            onValueChange={(value) => onEditFormChange({ stageId: value })}
            disabled={saving}
          >
            <SelectTrigger className={selectClassName} aria-label="Bosqich">
              <SelectValue placeholder="Bosqichni tanlang" />
            </SelectTrigger>
            <SelectContent>
              {stages.map((stage) => (
                <SelectItem key={stage.id} value={stage.id}>
                  {stage.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <ReadOnlyInput value={stageName} />
        )}
      </DealFormField>

      <DealFormField label="Qiymati">
        {isEditing ? (
          <Input
            value={editForm.value}
            onChange={(event) => onEditFormChange({ value: event.target.value })}
            disabled={saving}
            inputMode="decimal"
            className={fieldClassName}
            aria-label="Bitim qiymati"
          />
        ) : (
          <ReadOnlyInput value={formatCurrency(deal.valueCents, deal.currency)} suffix={currencyToSelectValue(deal.currency)} />
        )}
      </DealFormField>
    </section>
  )
}

function DealFormField({ children, label }: { children: ReactNode; label: string }) {
  return (
    <label className="space-y-2">
      <span className="block text-[11px] font-bold uppercase tracking-[0.14em] text-neutral-500">
        {label}
      </span>
      {children}
    </label>
  )
}

function ReadOnlyInput({
  placeholder,
  suffix,
  value,
}: {
  placeholder?: string
  suffix?: string
  value: string
}) {
  return (
    <div className="flex h-12 items-center rounded-md border border-neutral-800 bg-neutral-950 px-4 text-base font-semibold text-neutral-100">
      <span className={value ? 'truncate' : 'truncate text-neutral-600'}>{value || placeholder || ''}</span>
      {suffix ? <span className="ml-2 shrink-0 text-sm font-medium text-neutral-500">{suffix}</span> : null}
    </div>
  )
}

function getContactNameParts(deal: Deal): ContactNameParts {
  const identity = deal.contact?.identities?.find((item) => item.firstName || item.lastName)
  const firstName = deal.lead?.firstName?.trim() || identity?.firstName?.trim() || ''
  const lastName = deal.lead?.lastName?.trim() || identity?.lastName?.trim() || ''

  if (firstName || lastName) {
    return { firstName, lastName }
  }

  const contactName = deal.contact?.name?.trim() || deal.lead?.name?.trim() || ''
  if (!contactName) {
    return { firstName: '', lastName: '' }
  }

  const [firstPart = '', ...restParts] = contactName.split(/\s+/)

  return {
    firstName: firstPart,
    lastName: restParts.join(' '),
  }
}

const fieldClassName =
  'h-12 rounded-md border-neutral-800 bg-neutral-950 px-4 text-base font-semibold text-neutral-100 shadow-none placeholder:text-neutral-600'

const selectClassName =
  'h-12 w-full rounded-md border-neutral-800 bg-neutral-950 px-4 text-base font-semibold text-neutral-100 shadow-none'
