"use client"

import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import type { AutomationConfigRecord, AutomationConfigValue } from "./types"

export type SetConfig = (key: string, value: AutomationConfigValue) => void

export function readString(config: AutomationConfigRecord, key: string): string {
  const value = config[key]
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? String(value) : ""
}

function readBoolean(config: AutomationConfigRecord, key: string): boolean {
  return config[key] === true
}

function readStringArray(config: AutomationConfigRecord, key: string): string[] {
  const value = config[key]
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []
}

function parseCsv(value: string): string[] {
  return value.split(",").map((item) => item.trim()).filter(Boolean)
}

export function TextField({ label, field, config, setConfig }: { label: string; field: string; config: AutomationConfigRecord; setConfig: SetConfig }) {
  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      <Input value={readString(config, field)} onChange={(event) => setConfig(field, event.target.value)} />
    </div>
  )
}

export function NumberField({ label, field, config, setConfig }: { label: string; field: string; config: AutomationConfigRecord; setConfig: SetConfig }) {
  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      <Input type="number" value={readString(config, field)} onChange={(event) => setConfig(field, Number(event.target.value || 0))} />
    </div>
  )
}

export function SelectField({
  label,
  field,
  config,
  setConfig,
  options,
}: {
  label: string
  field: string
  config: AutomationConfigRecord
  setConfig: SetConfig
  options: Array<[string, string]>
}) {
  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      <Select value={readString(config, field) || options[0]?.[0]} onValueChange={(value) => setConfig(field, value)}>
        <SelectTrigger><SelectValue /></SelectTrigger>
        <SelectContent>
          {options.map(([value, title]) => <SelectItem key={value} value={value}>{title}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  )
}

export function ValuesText({ label, config, setConfig }: { label: string; config: AutomationConfigRecord; setConfig: SetConfig }) {
  const field = config.fieldsText !== undefined ? "fieldsText" : "valuesText"
  return (
    <div className="space-y-2 md:col-span-2">
      <Label>{label}</Label>
      <Textarea value={readString(config, field)} onChange={(event) => setConfig(field, event.target.value)} />
    </div>
  )
}

export function FieldsCsv({ config, setConfig }: { config: AutomationConfigRecord; setConfig: SetConfig }) {
  return (
    <div className="space-y-2 md:col-span-2">
      <Label>Olinadigan maydonlar</Label>
      <Input value={readStringArray(config, "fields").join(", ")} onChange={(event) => setConfig("fields", parseCsv(event.target.value))} placeholder="Bo‘sh bo‘lsa barchasi" />
    </div>
  )
}

export function BooleanSwitch({ label, field, config, setConfig }: { label: string; field: string; config: AutomationConfigRecord; setConfig: SetConfig }) {
  return (
    <div className="flex items-center gap-2 pt-2">
      <Switch checked={readBoolean(config, field)} onCheckedChange={(checked) => setConfig(field, checked)} />
      <span className="text-sm text-neutral-500 dark:text-neutral-400">{label}</span>
    </div>
  )
}
