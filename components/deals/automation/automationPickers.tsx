"use client"

import { useId, useState } from "react"
import useSWR from "swr"
import { DealPicker } from "@/components/ui/DealPicker"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { MultiMemberPicker } from "@/components/ui/MultiMemberPicker"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { api } from "@/lib/client/api"
import { CommaListInput, readString, readStringArray, type SetConfig } from "./advancedAutomationFieldUtils"
import type { AutomationConfigRecord } from "./types"

interface PipelineOption {
  id: string
  name: string
  stages: Array<{ id: string; name: string }>
}

interface MemberOption {
  userId: string
  user: { id: string; name: string | null; email: string }
  customRole: { id: string; name: string } | null
}

interface Option {
  value: string
  label: string
}

const NONE_VALUE = "__none__"
const SWR_OPTIONS = { revalidateOnFocus: false, shouldRetryOnError: false }

export function useAutomationMembers() {
  const { data, error } = useSWR(
    "/api/settings/workspace/members",
    (url: string) => api.request<{ members?: MemberOption[] }>(url),
    SWR_OPTIONS
  )
  return { members: data?.members ?? [], failed: Boolean(error) }
}

export function useAutomationOrgUnits() {
  const { data, error } = useSWR(
    "/api/org-structure",
    (url: string) => api.request<{ flatUnits?: Array<{ id: string; name: string }> }>(url),
    SWR_OPTIONS
  )
  return { orgUnits: data?.flatUnits ?? [], failed: Boolean(error) }
}

function useDealPipelines() {
  const { data, error } = useSWR(
    "/api/pipelines?purpose=deals",
    (url: string) => api.request<{ pipelines: PipelineOption[] }>(url),
    SWR_OPTIONS
  )
  return { pipelines: data?.pipelines ?? [], failed: Boolean(error) }
}

function memberLabel(member: MemberOption): string {
  return member.user.name || member.user.email
}

export function OptionSelect({
  disabled,
  failed,
  fallbackPlaceholder = "ID",
  label,
  noneLabel,
  onChange,
  options,
  placeholder,
  value,
}: {
  disabled?: boolean
  fallbackPlaceholder?: string
  /** Ro‘yxat yuklanmasa (masalan, ruxsat yo‘q) qiymatni qo‘lda kiritish mumkin bo‘lib qoladi */
  failed: boolean
  label: string
  /** Berilsa, tanlovni bekor qilish mumkin */
  noneLabel?: string
  onChange: (value: string) => void
  options: Option[]
  placeholder?: string
  value: string
}) {
  const id = useId()
  // Shablon tokeni yoki o‘chirilgan element ID’si ham ko‘rinib tursin
  const items = value && !options.some((option) => option.value === value) ? [{ value, label: value }, ...options] : options

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {failed ? (
        <Input id={id} value={value} onChange={(event) => onChange(event.target.value)} placeholder={fallbackPlaceholder} />
      ) : (
        <Select
          value={value || (noneLabel ? NONE_VALUE : "")}
          onValueChange={(next) => onChange(next === NONE_VALUE ? "" : next)}
          disabled={disabled}
        >
          <SelectTrigger id={id}>
            <SelectValue placeholder={placeholder} />
          </SelectTrigger>
          <SelectContent>
            {noneLabel ? <SelectItem value={NONE_VALUE}>{noneLabel}</SelectItem> : null}
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </div>
  )
}

export function MemberField({
  config,
  field,
  label,
  noneLabel,
  setConfig,
}: {
  config: AutomationConfigRecord
  field: string
  label: string
  noneLabel?: string
  setConfig: SetConfig
}) {
  const { members, failed } = useAutomationMembers()
  return (
    <OptionSelect
      failed={failed}
      label={label}
      noneLabel={noneLabel}
      onChange={(value) => setConfig(field, value)}
      options={members.map((member) => ({ value: member.userId, label: memberLabel(member) }))}
      placeholder="Xodim tanlang"
      value={readString(config, field)}
    />
  )
}

export function MultiMemberField({
  config,
  field,
  label,
  setConfig,
}: {
  config: AutomationConfigRecord
  field: string
  label: string
  setConfig: SetConfig
}) {
  const { members, failed } = useAutomationMembers()
  const userIds = readStringArray(config, field)
  const inputId = useId()

  return (
    <div className="space-y-2 md:col-span-2">
      <Label htmlFor={inputId}>{label}</Label>
      {failed ? (
        <CommaListInput id={inputId} value={userIds} onChange={(ids) => setConfig(field, ids)} placeholder="ID, ID" />
      ) : (
        <MultiMemberPicker
          id={inputId}
          value={userIds.map((id) => {
            const member = members.find((item) => item.userId === id)
            return { id, name: member ? memberLabel(member) : id }
          })}
          onChange={(selected) => setConfig(field, selected.map((member) => member.id))}
          placeholder="Xodimlarni tanlang"
        />
      )}
    </div>
  )
}

export function DealField({
  config,
  field,
  label,
  placeholder,
  setConfig,
}: {
  config: AutomationConfigRecord
  field: string
  label: string
  placeholder: string
  setConfig: SetConfig
}) {
  const dealId = readString(config, field)
  const [title, setTitle] = useState("")
  const id = useId()
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <DealPicker
        id={id}
        value={dealId ? { id: dealId, title: title || dealId } : null}
        onChange={(deal) => {
          setTitle(deal?.title ?? "")
          setConfig(field, deal?.id ?? "")
        }}
        placeholder={placeholder}
      />
    </div>
  )
}

/** Bitta bosqich: voronkalar bir nechta bo‘lsa, nomi ham ko‘rsatiladi */
export function StageField({
  config,
  field,
  label,
  noneLabel,
  setConfig,
}: {
  config: AutomationConfigRecord
  field: string
  label: string
  noneLabel?: string
  setConfig: SetConfig
}) {
  const { pipelines, failed } = useDealPipelines()
  return (
    <OptionSelect
      failed={failed}
      label={label}
      noneLabel={noneLabel}
      onChange={(value) => setConfig(field, value)}
      options={pipelines.flatMap((pipeline) =>
        pipeline.stages.map((stage) => ({
          value: stage.id,
          label: pipelines.length > 1 ? `${pipeline.name} — ${stage.name}` : stage.name,
        }))
      )}
      placeholder="Bosqich tanlang"
      value={readString(config, field)}
    />
  )
}

/** Voronka va uning bosqichi: voronka almashsa, bosqich ham shu voronkaniki bo‘ladi */
export function PipelineStageFields({
  config,
  noneLabel,
  pipelineField,
  setConfig,
  stageField,
}: {
  config: AutomationConfigRecord
  noneLabel?: string
  pipelineField: string
  setConfig: SetConfig
  stageField: string
}) {
  const { pipelines, failed } = useDealPipelines()
  const stageId = readString(config, stageField)
  const pipelineId =
    readString(config, pipelineField) ||
    pipelines.find((pipeline) => pipeline.stages.some((stage) => stage.id === stageId))?.id ||
    ""
  const stages = pipelines.find((pipeline) => pipeline.id === pipelineId)?.stages ?? []

  return (
    <>
      <OptionSelect
        failed={failed}
        label="Maqsad voronka"
        noneLabel={noneLabel}
        onChange={(value) => {
          setConfig(pipelineField, value)
          if (!failed) setConfig(stageField, pipelines.find((pipeline) => pipeline.id === value)?.stages[0]?.id ?? "")
        }}
        options={pipelines.map((pipeline) => ({ value: pipeline.id, label: pipeline.name }))}
        placeholder="Voronka tanlang"
        value={pipelineId}
      />
      <OptionSelect
        disabled={!pipelineId}
        failed={failed}
        label="Maqsad bosqich"
        onChange={(value) => setConfig(stageField, value)}
        options={stages.map((stage) => ({ value: stage.id, label: stage.name }))}
        placeholder={pipelineId ? "Bosqich tanlang" : "Avval voronkani tanlang"}
        value={stageId}
      />
    </>
  )
}
