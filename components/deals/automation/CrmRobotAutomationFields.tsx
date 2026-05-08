"use client"

import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import type { ActionType, TriggerType } from "@/lib/types/automation"
import type { AutomationConfigRecord, AutomationConfigValue } from "./types"

type SetConfig = (key: string, value: AutomationConfigValue) => void

const RECURRING_ACTIONS = new Set<ActionType>(["create_repeat_lead", "copy_deal"])
const WORKFLOW_ACTIONS = new Set<ActionType>([
  "update_crm_item",
  "change_observers",
  "change_responsible_person",
  "change_stage",
  "change_pipeline",
  "delete_crm_item",
])
const CUSTOMER_INFO_ACTIONS = new Set<ActionType>(["update_contact", "update_company", "add_customer_to_exceptions"])
const PRODUCT_ACTIONS = new Set<ActionType>(["add_product_item", "copy_or_move_product_items", "delete_product_items"])

export function isCrmRobotAction(actionType: ActionType | null | undefined): actionType is ActionType {
  return Boolean(
    actionType &&
      (RECURRING_ACTIONS.has(actionType) ||
        WORKFLOW_ACTIONS.has(actionType) ||
        CUSTOMER_INFO_ACTIONS.has(actionType) ||
        PRODUCT_ACTIONS.has(actionType))
  )
}

function readString(config: AutomationConfigRecord, key: string): string {
  const value = config[key]
  return typeof value === "string" || typeof value === "number" ? String(value) : ""
}

function readBoolean(config: AutomationConfigRecord, key: string, fallback = false): boolean {
  const value = config[key]
  return typeof value === "boolean" ? value : fallback
}

function readStringArray(config: AutomationConfigRecord, key: string): string[] {
  const value = config[key]
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === "string")
}

function parseCommaSeparatedList(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
}

function BooleanSwitch({
  checked,
  label,
  onChange,
}: {
  checked: boolean
  label: string
  onChange: (checked: boolean) => void
}) {
  return (
    <div className="flex items-center gap-2 pt-2">
      <Switch checked={checked} onCheckedChange={onChange} />
      <span className="text-sm text-neutral-500 dark:text-neutral-400">{label}</span>
    </div>
  )
}

export function CrmRobotActionFields({
  actionType,
  config,
  setActionConfig,
}: {
  actionType: ActionType | null | undefined
  config: AutomationConfigRecord
  setActionConfig: SetConfig
}) {
  if (actionType === "create_repeat_lead") {
    return (
      <>
        <div className="space-y-2">
          <Label>Lid nomi shabloni</Label>
          <Input value={readString(config, "titleTemplate")} onChange={(event) => setActionConfig("titleTemplate", event.target.value)} />
        </div>
        <div className="space-y-2">
          <Label>Yangi lid holati</Label>
          <Input value={readString(config, "status") || "NEW"} onChange={(event) => setActionConfig("status", event.target.value)} />
        </div>
        <BooleanSwitch checked={readBoolean(config, "copyContact", true)} label="Kontaktni bog‘lash" onChange={(value) => setActionConfig("copyContact", value)} />
        <BooleanSwitch
          checked={readBoolean(config, "skipIfCustomerException", true)}
          label="Istisnodagi mijozlarni o‘tkazib yuborish"
          onChange={(value) => setActionConfig("skipIfCustomerException", value)}
        />
      </>
    )
  }

  if (actionType === "copy_deal") {
    return (
      <>
        <div className="space-y-2">
          <Label>Yangi bitim nomi shabloni</Label>
          <Input value={readString(config, "titleTemplate")} onChange={(event) => setActionConfig("titleTemplate", event.target.value)} />
        </div>
        <div className="space-y-2">
          <Label>Maqsad voronka ID</Label>
          <Input value={readString(config, "targetPipelineId")} onChange={(event) => setActionConfig("targetPipelineId", event.target.value)} />
        </div>
        <div className="space-y-2">
          <Label>Maqsad bosqich ID</Label>
          <Input value={readString(config, "targetStageId")} onChange={(event) => setActionConfig("targetStageId", event.target.value)} />
        </div>
        <div className="space-y-2">
          <Label>Mas’ul xodim ID</Label>
          <Input value={readString(config, "ownerId")} onChange={(event) => setActionConfig("ownerId", event.target.value)} />
        </div>
        <BooleanSwitch checked={readBoolean(config, "copyPaymentProducts", true)} label="Mahsulotlarni ham nusxalash" onChange={(value) => setActionConfig("copyPaymentProducts", value)} />
      </>
    )
  }

  if (actionType === "update_crm_item") {
    return (
      <div className="space-y-2 md:col-span-2">
        <Label>O‘zgartiriladigan maydonlar</Label>
        <Textarea
          value={readString(config, "fieldsText")}
          onChange={(event) => setActionConfig("fieldsText", event.target.value)}
          placeholder={"title=Yangi nom\npriority=high\nvalueCents=100000"}
        />
      </div>
    )
  }

  if (actionType === "change_observers") {
    return (
      <>
        <div className="space-y-2 md:col-span-2">
          <Label>Kuzatuvchi user ID’lari</Label>
          <Input
            value={readStringArray(config, "observerUserIds").join(", ")}
            onChange={(event) => setActionConfig("observerUserIds", parseCommaSeparatedList(event.target.value))}
          />
        </div>
        <div className="space-y-2">
          <Label>Amal</Label>
          <Select value={readString(config, "mode") || "replace"} onValueChange={(value) => setActionConfig("mode", value)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="replace">Almashtirish</SelectItem>
              <SelectItem value="add">Qo‘shish</SelectItem>
              <SelectItem value="remove">Olib tashlash</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </>
    )
  }

  if (actionType === "change_responsible_person") {
    return <IdField label="Yangi mas’ul user ID" field="userId" config={config} setActionConfig={setActionConfig} />
  }

  if (actionType === "change_stage") {
    return <IdField label="Maqsad bosqich ID" field="stageId" config={config} setActionConfig={setActionConfig} />
  }

  if (actionType === "change_pipeline") {
    return (
      <>
        <IdField label="Maqsad voronka ID" field="pipelineId" config={config} setActionConfig={setActionConfig} />
        <IdField label="Maqsad bosqich ID" field="stageId" config={config} setActionConfig={setActionConfig} />
      </>
    )
  }

  if (actionType === "delete_crm_item") {
    return <p className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200 md:col-span-2">Bu robot bitimni faqat soft-delete qiladi, bazadan fizik o‘chirmaydi.</p>
  }

  if (actionType === "update_contact" || actionType === "update_company") {
    return (
      <>
        {actionType === "update_company" ? <IdField label="Tafsilot turi" field="detailsType" config={config} setActionConfig={setActionConfig} /> : null}
        <div className="space-y-2 md:col-span-2">
          <Label>{actionType === "update_contact" ? "Kontakt maydonlari" : "Kompaniya rekvizitlari"}</Label>
          <Textarea value={readString(config, "valuesText")} onChange={(event) => setActionConfig("valuesText", event.target.value)} />
        </div>
      </>
    )
  }

  if (actionType === "add_customer_to_exceptions") {
    return <IdField label="Sabab" field="reason" config={config} setActionConfig={setActionConfig} />
  }

  if (actionType === "add_product_item") {
    return (
      <>
        <IdField label="Mahsulot nomi" field="name" config={config} setActionConfig={setActionConfig} />
        <NumberField label="Narx, cent/tiyin" field="priceCents" config={config} setActionConfig={setActionConfig} />
        <NumberField label="Miqdor" field="quantity" config={config} setActionConfig={setActionConfig} />
        <NumberField label="Chegirma, %" field="discountPercent" config={config} setActionConfig={setActionConfig} />
      </>
    )
  }

  if (actionType === "copy_or_move_product_items") {
    return (
      <>
        <IdField label="Manba bitim ID" field="sourceDealId" config={config} setActionConfig={setActionConfig} />
        <IdField label="Maqsad bitim ID" field="targetDealId" config={config} setActionConfig={setActionConfig} />
        <div className="space-y-2">
          <Label>Amal</Label>
          <Select value={readString(config, "mode") || "copy"} onValueChange={(value) => setActionConfig("mode", value)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="copy">Nusxalash</SelectItem>
              <SelectItem value="move">Ko‘chirish</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </>
    )
  }

  if (actionType === "delete_product_items") {
    return (
      <div className="space-y-2">
        <Label>Qaysi mahsulotlar</Label>
        <Select value={readString(config, "scope") || "latest"} onValueChange={(value) => setActionConfig("scope", value)}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="latest">Oxirgi ro‘yxat</SelectItem>
            <SelectItem value="all">Barchasi</SelectItem>
          </SelectContent>
        </Select>
      </div>
    )
  }

  return null
}

function IdField({ label, field, config, setActionConfig }: { label: string; field: string; config: AutomationConfigRecord; setActionConfig: SetConfig }) {
  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      <Input value={readString(config, field)} onChange={(event) => setActionConfig(field, event.target.value)} />
    </div>
  )
}

function NumberField({ label, field, config, setActionConfig }: { label: string; field: string; config: AutomationConfigRecord; setActionConfig: SetConfig }) {
  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      <Input type="number" min={0} value={readString(config, field)} onChange={(event) => setActionConfig(field, Number(event.target.value || 0))} />
    </div>
  )
}

export function CrmRobotTriggerFields({
  triggerType,
  triggerConfig,
  setTriggerConfig,
}: {
  triggerType: TriggerType
  triggerConfig: AutomationConfigRecord
  setTriggerConfig: SetConfig
}) {
  if (triggerType === "item_field_changed") {
    return (
      <>
        <IdField label="Maydon nomi" field="field" config={triggerConfig} setActionConfig={setTriggerConfig} />
        <IdField label="Oldingi qiymat" field="from" config={triggerConfig} setActionConfig={setTriggerConfig} />
        <IdField label="Yangi qiymat" field="to" config={triggerConfig} setActionConfig={setTriggerConfig} />
      </>
    )
  }

  if (triggerType === "responsible_person_changed") {
    return (
      <>
        <IdField label="Oldingi mas’ul user ID" field="fromUserId" config={triggerConfig} setActionConfig={setTriggerConfig} />
        <IdField label="Yangi mas’ul user ID" field="toUserId" config={triggerConfig} setActionConfig={setTriggerConfig} />
      </>
    )
  }

  return null
}
