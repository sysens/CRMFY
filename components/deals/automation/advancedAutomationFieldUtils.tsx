"use client"

import { useId, useState } from "react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { parseMoneyInputToCents } from "@/lib/currency"
import { cn } from "@/lib/utils"
import { VALIDATION_VALUE_NON_NEGATIVE } from "../constants"
import { centsToValue } from "../utils/formatters"
import type { AutomationConfigRecord, AutomationConfigValue } from "./types"

export type SetConfig = (key: string, value: AutomationConfigValue) => void

export function readString(config: AutomationConfigRecord, key: string): string {
  const value = config[key]
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? String(value) : ""
}

function readBoolean(config: AutomationConfigRecord, key: string, fallback: boolean): boolean {
  const value = config[key]
  return typeof value === "boolean" ? value : fallback
}

export function readStringArray(config: AutomationConfigRecord, key: string): string[] {
  const value = config[key]
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []
}

/** Bo‘sh maydon 0 ga aylanmasin: "" saqlashda tashlab yuboriladi (api.ts) */
export function parseNumberInput(value: string): number | "" {
  return value === "" ? "" : Number(value)
}

/** Xom matn shu yerda turadi: ro‘yxatdan qayta yig‘ilsa, yozilgan vergul darhol yo‘qolib qoladi */
export function CommaListInput({
  id,
  onChange,
  placeholder,
  value,
}: {
  id?: string
  onChange: (items: string[]) => void
  placeholder?: string
  value: string[]
}) {
  const [text, setText] = useState(() => value.join(", "))
  return (
    <Input
      id={id}
      value={text}
      onChange={(event) => {
        setText(event.target.value)
        onChange(event.target.value.split(",").map((item) => item.trim()).filter(Boolean))
      }}
      placeholder={placeholder}
    />
  )
}

/** Summa butun birlikda yoziladi, sozlamada esa tiyinda saqlanadi */
export function MoneyField({ label, field, config, setConfig }: { label: string; field: string; config: AutomationConfigRecord; setConfig: SetConfig }) {
  const id = useId()
  const [text, setText] = useState(() => {
    const cents = readString(config, field)
    return cents === "" ? "" : String(centsToValue(Number(cents)))
  })
  const invalid = parseMoneyInputToCents(text) === null
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        inputMode="decimal"
        aria-invalid={invalid}
        aria-describedby={invalid ? `${id}-error` : undefined}
        value={text}
        onChange={(event) => {
          setText(event.target.value)
          // Noto‘g‘ri summa NaN bo‘lib ketadi va server uni rad etadi: eski summa indamay saqlanib qolmasin
          setConfig(field, event.target.value.trim() === "" ? "" : parseMoneyInputToCents(event.target.value) ?? NaN)
        }}
      />
      {invalid ? <p id={`${id}-error`} className="text-xs text-destructive">{VALIDATION_VALUE_NON_NEGATIVE}</p> : null}
    </div>
  )
}

/** Har qatordagi "nomi=narx": ekranda butun birlikda, sozlamada tiyinda. Tokenli qatorga tegilmaydi. */
function mapLinePrices(text: string, convert: (amount: string) => number | null): string {
  return text.replace(/^([^=\n]+=[ \t]*)(\d[\d\s.,]*?)(?=[^\d\n]*$)/gm, (line, name: string, amount: string) => {
    const price = convert(amount)
    return price === null ? line : `${name}${price}`
  })
}

/** Xom matn CommaListInput dagidek shu yerda turadi */
export function PricedLinesField({ label, field, config, setConfig, placeholder }: { label: string; field: string; config: AutomationConfigRecord; setConfig: SetConfig; placeholder?: string }) {
  const id = useId()
  const [text, setText] = useState(() => mapLinePrices(readString(config, field), (amount) => centsToValue(Number(amount.replace(/\D/g, "")))))
  return (
    <div className="space-y-2 md:col-span-2">
      <Label htmlFor={id}>{label}</Label>
      <Textarea
        id={id}
        value={text}
        onChange={(event) => {
          setText(event.target.value)
          // Bu yerda nuqta ham minglik ajratgich: "1.500.000"
          setConfig(field, mapLinePrices(event.target.value, (amount) => parseMoneyInputToCents(amount.replace(/\.(?=\d{3}(?!\d))/g, ""))))
        }}
        placeholder={placeholder}
      />
    </div>
  )
}

interface ConfigFieldProps {
  label: string
  field: string
  config: AutomationConfigRecord
  setConfig: SetConfig
  placeholder?: string
}

export function TextField({ label, field, config, setConfig, placeholder }: ConfigFieldProps) {
  const id = useId()
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} value={readString(config, field)} onChange={(event) => setConfig(field, event.target.value)} placeholder={placeholder} />
    </div>
  )
}

export function NumberField({ label, field, config, setConfig, placeholder, min }: ConfigFieldProps & { min?: number }) {
  const id = useId()
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="number"
        min={min}
        value={readString(config, field)}
        onChange={(event) => setConfig(field, parseNumberInput(event.target.value))}
        placeholder={placeholder}
      />
    </div>
  )
}

export function SelectField({
  label,
  field,
  config,
  setConfig,
  options,
  fallback = options[0]?.[0],
}: Omit<ConfigFieldProps, "placeholder"> & {
  options: ReadonlyArray<readonly [string, string]>
  /** Sozlama hali saqlanmagan bo‘lsa, serverdagi standart qiymat */
  fallback?: string
}) {
  const id = useId()
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Select value={readString(config, field) || fallback} onValueChange={(value) => setConfig(field, value)}>
        <SelectTrigger id={id}><SelectValue /></SelectTrigger>
        <SelectContent>
          {options.map(([value, title]) => <SelectItem key={value} value={value}>{title}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  )
}

export function TextAreaField({ label, field, config, setConfig, placeholder, maxLength }: ConfigFieldProps & { maxLength?: number }) {
  const id = useId()
  return (
    <div className="space-y-2 md:col-span-2">
      <Label htmlFor={id}>{label}</Label>
      <Textarea
        id={id}
        value={readString(config, field)}
        maxLength={maxLength}
        onChange={(event) => setConfig(field, event.target.value)}
        placeholder={placeholder}
      />
    </div>
  )
}

export function CommaListField({ label, field, config, setConfig, placeholder }: ConfigFieldProps) {
  const id = useId()
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <CommaListInput id={id} value={readStringArray(config, field)} onChange={(items) => setConfig(field, items)} placeholder={placeholder} />
    </div>
  )
}

export function FieldsCsv({ config, setConfig }: { config: AutomationConfigRecord; setConfig: SetConfig }) {
  return (
    <div className="space-y-2 md:col-span-2">
      <CommaListField label="Olinadigan maydonlar" field="fields" config={config} setConfig={setConfig} placeholder="Bo‘sh bo‘lsa barchasi" />
      <p className="text-xs text-neutral-500 dark:text-neutral-400">
        Keyingi robotlar matnida {"{{runtime.maydon}}"} ko‘rinishida ishlatiladi, masalan {"{{runtime.phone}}"}.
      </p>
    </div>
  )
}

export function BooleanSwitch({
  label,
  field,
  config,
  setConfig,
  fallback = false,
  className,
}: Omit<ConfigFieldProps, "placeholder"> & {
  /** Sozlama hali saqlanmagan bo‘lsa, serverdagi standart qiymat */
  fallback?: boolean
  className?: string
}) {
  const id = useId()
  return (
    <div className={cn("flex items-center gap-2 pt-2", className)}>
      <Switch id={id} checked={readBoolean(config, field, fallback)} onCheckedChange={(checked) => setConfig(field, checked)} />
      <label htmlFor={id} className="text-sm text-neutral-500 dark:text-neutral-400">{label}</label>
    </div>
  )
}
