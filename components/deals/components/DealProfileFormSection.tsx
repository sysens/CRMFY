'use client'

import type { ReactNode } from 'react'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { CURRENCY_SELECT_OPTIONS } from '@/lib/currency'
import { LABEL_CURRENCY } from '../constants'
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
            maxLength={255}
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
            <SelectTrigger aria-label="Bosqich">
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
          <div className="flex">
            <Input
              value={editForm.value}
              onChange={(event) => onEditFormChange({ value: event.target.value })}
              disabled={saving}
              inputMode="decimal"
              className="rounded-r-none border-r-0"
              aria-label="Bitim qiymati"
            />
            <Select
              value={editForm.currency}
              onValueChange={(value) => onEditFormChange({ currency: value })}
              disabled={saving}
            >
              <SelectTrigger className="w-28 shrink-0 rounded-l-none" aria-label={LABEL_CURRENCY}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CURRENCY_SELECT_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : (
          <ReadOnlyInput value={formatCurrency(deal.valueCents, deal.currency)} />
        )}
      </DealFormField>
    </section>
  )
}

function DealFormField({ children, label }: { children: ReactNode; label: string }) {
  return (
    <label className="space-y-2">
      <span className="block text-sm font-medium">
        {label}
      </span>
      {children}
    </label>
  )
}

function ReadOnlyInput({
  placeholder,
  value,
}: {
  placeholder?: string
  value: string
}) {
  return (
    <div className="flex h-10 items-center rounded-lg border border-border px-3 text-sm">
      <span className={value ? 'truncate' : 'truncate text-neutral-500 dark:text-neutral-400'}>{value || placeholder || ''}</span>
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
