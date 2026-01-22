'use client'

import React from 'react'
import { X, Archive, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { MemberPicker } from '@/components/ui/MemberPicker'
import { Checkbox } from "@/components/ui/checkbox"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { cn } from '@/lib/utils'
import {
  ContactFormState,
  CustomFieldDefinition,
  CustomFieldValueType,
  LeadSource,
} from './hooks/useContactsData'

interface ContactFormProps {
  form: ContactFormState
  setForm: React.Dispatch<React.SetStateAction<ContactFormState>>
  definitions: CustomFieldDefinition[]
  leadSources: LeadSource[]
  editingId: string | null
  submitting: boolean
  error: string | null
  message: string | null
  onSubmit: () => void
  onCancel: () => void
  onArchive?: (id: string) => void
}

export function ContactForm({
  form,
  setForm,
  definitions,
  leadSources,
  editingId,
  submitting,
  error,
  message,
  onSubmit,
  onCancel,
  onArchive,
}: ContactFormProps) {
  return (
    <div className="bg-card border border-border rounded-lg p-4 shadow-sm">
      <div className="flex items-center justify-between mb-3">
        <div className="font-semibold text-foreground text-sm">
          {editingId ? 'Kontaktni tahrirlash' : 'Kontakt yaratish'}
        </div>
        {editingId ? (
          <Button variant="ghost" size="sm" onClick={onCancel} className="text-muted-foreground">
            <X size={14} className="mr-1" /> Bekor qilish
          </Button>
        ) : null}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
        <Input
          placeholder="Ism"
          value={form.name}
          onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
          className="md:col-span-1"
        />
        <Input
          placeholder="Telefon"
          value={form.phone}
          onChange={(e) => setForm((prev) => ({ ...prev, phone: e.target.value }))}
          className="md:col-span-1"
        />
        <Input
          placeholder="Email"
          type="email"
          value={form.email}
          onChange={(e) => setForm((prev) => ({ ...prev, email: e.target.value }))}
          className="md:col-span-1"
        />
        <MemberPicker
          value={form.owner}
          onChange={(val) => setForm((prev) => ({ ...prev, owner: val }))}
          className="md:col-span-1"
        />
        <Select
          value={form.leadSourceId}
          onValueChange={(val) => setForm((prev) => ({ ...prev, leadSourceId: val }))}
        >
          <SelectTrigger className="md:col-span-1 bg-background border-border">
            <SelectValue placeholder="Manba..." />
          </SelectTrigger>
          <SelectContent>
            {leadSources.map((s) => (
              <SelectItem key={s.id} value={s.id}>
                {s.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {definitions.length ? (
        <div className="mt-4 space-y-3">
          <div className="text-xs font-semibold text-muted-foreground uppercase">Qo'shimcha maydonlar</div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {definitions.map((def) => {
              const options = def.optionsJson || []
              const value = form.customFieldValues[def.id]

              if (def.type === 'boolean') {
                return (
                  <div key={def.id} className="flex items-center gap-2">
                    <Checkbox
                      id={`cf-${def.id}`}
                      checked={Boolean(value)}
                      onCheckedChange={(checked) =>
                        setForm((prev) => ({
                          ...prev,
                          customFieldValues: { ...prev.customFieldValues, [def.id]: checked },
                        }))
                      }
                    />
                    <label htmlFor={`cf-${def.id}`} className="text-sm font-medium text-foreground cursor-pointer">
                      {def.label}
                    </label>
                  </div>
                )
              }

              if (def.type === 'single_select') {
                return (
                  <div key={def.id} className="flex flex-col gap-1 text-sm">
                    <span className="text-muted-foreground">{def.label}</span>
                    <Select
                      value={typeof value === 'string' ? value : ''}
                      onValueChange={(v) =>
                        setForm((prev) => ({
                          ...prev,
                          customFieldValues: { ...prev.customFieldValues, [def.id]: v },
                        }))
                      }
                    >
                      <SelectTrigger className="bg-background border-border h-10">
                        <SelectValue placeholder="Tanlang..." />
                      </SelectTrigger>
                      <SelectContent>
                        {options.map((opt) => (
                          <SelectItem key={opt} value={opt}>
                            {opt}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )
              }

              if (def.type === 'multi_select') {
                return (
                  <div key={def.id} className="flex flex-col gap-1 text-sm">
                    <span className="text-muted-foreground">{def.label}</span>
                    <Select
                      value={Array.isArray(value) && value.length > 0 ? value.join(',') : ''}
                      onValueChange={(v) => {
                        const current = Array.isArray(value) ? value : []
                        const newValue = current.includes(v)
                          ? current.filter((x: string) => x !== v)
                          : [...current, v]
                        setForm((prev) => ({
                          ...prev,
                          customFieldValues: { ...prev.customFieldValues, [def.id]: newValue },
                        }))
                      }}
                    >
                      <SelectTrigger className="bg-background border-border min-h-[40px]">
                        <SelectValue placeholder="Tanlang...">
                          {Array.isArray(value) && value.length > 0
                            ? `${value.length} ta tanlandi`
                            : 'Tanlang...'}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {options.map((opt) => {
                          const isSelected = Array.isArray(value) && value.includes(opt)
                          return (
                            <SelectItem key={opt} value={opt} className={cn(isSelected && "bg-primary/10")}>
                              <span className="flex items-center gap-2">
                                <span className={cn("w-3 h-3 border rounded", isSelected ? "bg-primary border-primary" : "border-muted-foreground")} />
                                {opt}
                              </span>
                            </SelectItem>
                          )
                        })}
                      </SelectContent>
                    </Select>
                  </div>
                )
              }

              return (
                <div key={def.id} className="flex flex-col gap-1 text-sm">
                  <span className="text-muted-foreground">{def.label}</span>
                  <Input
                    type={def.type === 'date' ? 'date' : def.type === 'number' ? 'number' : 'text'}
                    value={typeof value === 'string' || typeof value === 'number' ? String(value) : ''}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        customFieldValues: { ...prev.customFieldValues, [def.id]: e.target.value },
                      }))
                    }
                  />
                </div>
              )
            })}
          </div>
        </div>
      ) : null}

      <div className="flex items-center gap-2 mt-4">
        <Button size="sm" onClick={onSubmit} disabled={submitting} className="gap-2 bg-blue-600 hover:bg-blue-700 text-white">
          {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {editingId ? 'Saqlash' : 'Kontakt yaratish'}
        </Button>
        {editingId && onArchive ? (
          <Button
            size="sm"
            variant="outline"
            className="gap-2"
            onClick={() => onArchive(editingId)}
            disabled={submitting}
          >
            <Archive size={14} /> Arxivlash
          </Button>
        ) : null}
        {message ? <span className="text-xs text-green-600">{message}</span> : null}
        {error ? <span className="text-xs text-red-600">{error}</span> : null}
      </div>
    </div>
  )
}
