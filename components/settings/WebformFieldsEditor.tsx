"use client"

import { Plus, Trash2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

const FIELD_TYPES = [
  { value: "text", label: "Matn" },
  { value: "email", label: "Email" },
  { value: "phone", label: "Telefon" },
  { value: "textarea", label: "Uzun matn" },
] as const

/** /api/webforms'dagi fieldsJson chegarasi. */
const MAX_FIELDS = 50

export interface WebformField {
  key: string
  label: string
  type: (typeof FIELD_TYPES)[number]["value"]
  required?: boolean
}

interface WebformFieldsEditorProps {
  fields: WebformField[]
  onChange: (fields: WebformField[]) => void
}

export function WebformFieldsEditor({ fields, onChange }: WebformFieldsEditorProps) {
  const updateField = (index: number, patch: Partial<WebformField>) =>
    onChange(fields.map((field, current) => (current === index ? { ...field, ...patch } : field)))

  const addField = () => {
    let number = fields.length + 1
    while (fields.some((field) => field.key === `field_${number}`)) number += 1
    onChange([...fields, { key: `field_${number}`, label: "", type: "text", required: false }])
  }

  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-medium text-neutral-950 dark:text-neutral-50">Forma maydonlari</legend>
      <p className="text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
        <code>name</code>, <code>phone</code> va <code>email</code> kalitlari lidning ismi, telefoni va emailiga yoziladi.
        Boshqa maydonlar lid kartasida ko'rinadi; kaliti lidning maxsus maydoni kaliti bilan bir xil bo'lsa, o'sha maydonga ham yoziladi.
      </p>
      {fields.map((field, index) => (
        <div key={index} className="space-y-3 rounded-xl border border-border/70 p-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor={`wf-field-label-${index}`}>Maydon nomi</Label>
              <Input
                id={`wf-field-label-${index}`}
                value={field.label}
                maxLength={200}
                onChange={(event) => updateField(index, { label: event.target.value })}
                placeholder="Masalan: Shahar"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`wf-field-key-${index}`}>Kalit</Label>
              <Input
                id={`wf-field-key-${index}`}
                value={field.key}
                maxLength={64}
                onChange={(event) => updateField(index, { key: event.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`wf-field-type-${index}`}>Turi</Label>
              <Select value={field.type} onValueChange={(type) => updateField(index, { type: type as WebformField["type"] })}>
                <SelectTrigger id={`wf-field-type-${index}`} className="h-10 w-full border-border bg-neutral-50 dark:bg-neutral-950">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {FIELD_TYPES.map((type) => (
                    <SelectItem key={type.value} value={type.value}>
                      {type.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Checkbox
                id={`wf-field-required-${index}`}
                checked={Boolean(field.required)}
                onCheckedChange={(checked) => updateField(index, { required: Boolean(checked) })}
              />
              <Label htmlFor={`wf-field-required-${index}`} className="cursor-pointer text-sm font-normal">
                Majburiy
              </Label>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`${field.label || field.key} maydonini o'chirish`}
              onClick={() => onChange(fields.filter((_, current) => current !== index))}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" onClick={addField} disabled={fields.length >= MAX_FIELDS}>
        <Plus className="mr-2 h-4 w-4" /> Maydon qo'shish
      </Button>
    </fieldset>
  )
}
