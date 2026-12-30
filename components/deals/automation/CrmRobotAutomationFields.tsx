"use client"

import { DEAL_STATUS_LABELS } from "@/lib/constants"
import type { ActionType, TriggerType } from "@/lib/types/automation"
import {
  BooleanSwitch,
  MoneyField,
  NumberField,
  SelectField,
  TextAreaField,
  TextField,
  readString,
  type SetConfig,
} from "./advancedAutomationFieldUtils"
import { DealField, MemberField, MultiMemberField, PipelineStageFields, StageField } from "./automationPickers"
import type { AutomationConfigRecord } from "./types"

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
        <TextField label="Lid nomi shabloni" field="titleTemplate" config={config} setConfig={setActionConfig} />
        <TextField label="Yangi lid holati" field="status" config={config} setConfig={setActionConfig} placeholder="NEW" />
        <BooleanSwitch label="Kontaktni bog‘lash" field="copyContact" fallback config={config} setConfig={setActionConfig} />
        <BooleanSwitch label="Istisnodagi mijozlarni o‘tkazib yuborish" field="skipIfCustomerException" fallback config={config} setConfig={setActionConfig} />
      </>
    )
  }

  if (actionType === "copy_deal") {
    return (
      <>
        <TextField label="Yangi bitim nomi shabloni" field="titleTemplate" config={config} setConfig={setActionConfig} />
        <PipelineStageFields
          config={config}
          noneLabel="Joriy voronka va bosqich"
          pipelineField="targetPipelineId"
          setConfig={setActionConfig}
          stageField="targetStageId"
        />
        <MemberField label="Mas’ul xodim" noneLabel="Bitim mas’uli" field="ownerId" config={config} setConfig={setActionConfig} />
        <BooleanSwitch label="Mahsulotlarni ham nusxalash" field="copyPaymentProducts" fallback config={config} setConfig={setActionConfig} />
      </>
    )
  }

  if (actionType === "update_crm_item") {
    return (
      <TextAreaField
        label="O‘zgartiriladigan maydonlar"
        field="fieldsText"
        config={config}
        setConfig={setActionConfig}
        placeholder={"title=Yangi nom\npriority=high\nvalue=1000"}
      />
    )
  }

  if (actionType === "change_observers") {
    return (
      <>
        <MultiMemberField label="Kuzatuvchilar" field="observerUserIds" config={config} setConfig={setActionConfig} />
        <SelectField
          label="Amal"
          field="mode"
          config={config}
          setConfig={setActionConfig}
          options={[["replace", "Almashtirish"], ["add", "Qo‘shish"], ["remove", "Olib tashlash"]]}
        />
      </>
    )
  }

  if (actionType === "change_responsible_person") {
    return <MemberField label="Yangi mas’ul xodim" field="userId" config={config} setConfig={setActionConfig} />
  }

  if (actionType === "change_stage") {
    return <StageField label="Maqsad bosqich" field="stageId" config={config} setConfig={setActionConfig} />
  }

  if (actionType === "change_pipeline") {
    return (
      <PipelineStageFields config={config} pipelineField="pipelineId" setConfig={setActionConfig} stageField="stageId" />
    )
  }

  if (actionType === "delete_crm_item") {
    return <p className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200 md:col-span-2">Bu robot bitimni faqat soft-delete qiladi, bazadan fizik o‘chirmaydi.</p>
  }

  if (actionType === "update_contact" || actionType === "update_company") {
    return (
      <>
        {actionType === "update_company" ? <TextField label="Tafsilot turi" field="detailsType" config={config} setConfig={setActionConfig} /> : null}
        <TextAreaField
          label={actionType === "update_contact" ? "Kontakt maydonlari" : "Kompaniya rekvizitlari"}
          field="valuesText"
          config={config}
          setConfig={setActionConfig}
        />
      </>
    )
  }

  if (actionType === "add_customer_to_exceptions") {
    return <TextField label="Sabab" field="reason" config={config} setConfig={setActionConfig} />
  }

  if (actionType === "add_product_item") {
    return (
      <>
        <TextField label="Mahsulot nomi" field="name" config={config} setConfig={setActionConfig} />
        <MoneyField label="Narx" field="priceCents" config={config} setConfig={setActionConfig} />
        <NumberField label="Miqdor" field="quantity" min={0} config={config} setConfig={setActionConfig} />
        <NumberField label="Chegirma, %" field="discountPercent" min={0} config={config} setConfig={setActionConfig} />
      </>
    )
  }

  if (actionType === "copy_or_move_product_items") {
    return (
      <>
        <DealField label="Manba bitim" field="sourceDealId" config={config} setConfig={setActionConfig} placeholder="Bo‘sh bo‘lsa — joriy bitim" />
        <DealField label="Maqsad bitim" field="targetDealId" config={config} setConfig={setActionConfig} placeholder="Bo‘sh bo‘lsa — robot nusxalagan bitim" />
        <SelectField label="Amal" field="mode" config={config} setConfig={setActionConfig} options={[["copy", "Nusxalash"], ["move", "Ko‘chirish"]]} />
      </>
    )
  }

  if (actionType === "delete_product_items") {
    return (
      <SelectField label="Qaysi mahsulotlar" field="scope" config={config} setConfig={setActionConfig} options={[["latest", "Oxirgi ro‘yxat"], ["all", "Barchasi"]]} />
    )
  }

  return null
}

/** Bitim tahrirlanganda o‘zgarishi kuzatiladigan maydonlar (deal-management.service.ts → trackedFieldChanges) */
const WATCHED_FIELDS: Array<[string, string]> = [
  ["status", "Holat"],
  ["valueCents", "Summa"],
  ["currency", "Valyuta"],
  ["title", "Bitim nomi"],
  ["leadSourceId", "Lid manbasi"],
]
const ANY_VALUE = "any"

function ChangedValueField({ label, field, config, setConfig }: { label: string; field: "from" | "to"; config: AutomationConfigRecord; setConfig: SetConfig }) {
  if (config.field === "valueCents") {
    return <MoneyField label={label} field={field} config={config} setConfig={setConfig} />
  }
  if (config.field === "status") {
    return (
      <SelectField
        label={label}
        field={field}
        config={config}
        setConfig={(key, value) => setConfig(key, value === ANY_VALUE ? "" : value)}
        options={[[ANY_VALUE, "Istalgan"], ...Object.entries(DEAL_STATUS_LABELS)]}
      />
    )
  }
  // Manba ID si foydalanuvchiga ko‘rinmaydi: faqat avval saqlangan qiymat ko‘rsatiladi
  if (config.field === "leadSourceId" && !readString(config, field)) return null
  return <TextField label={label} field={field} config={config} setConfig={setConfig} />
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
    const field = readString(triggerConfig, "field")
    return (
      <>
        <SelectField
          label="Maydon"
          field="field"
          config={triggerConfig}
          setConfig={(key, value) => {
            setTriggerConfig(key, value)
            setTriggerConfig("from", "")
            setTriggerConfig("to", "")
          }}
          options={!field || WATCHED_FIELDS.some(([value]) => value === field) ? WATCHED_FIELDS : [...WATCHED_FIELDS, [field, field]]}
        />
        <ChangedValueField label="Oldingi qiymat" field="from" config={triggerConfig} setConfig={setTriggerConfig} />
        <ChangedValueField label="Yangi qiymat" field="to" config={triggerConfig} setConfig={setTriggerConfig} />
      </>
    )
  }

  if (triggerType === "responsible_person_changed") {
    return (
      <>
        <MemberField label="Oldingi mas’ul" noneLabel="Istalgan xodim" field="fromUserId" config={triggerConfig} setConfig={setTriggerConfig} />
        <MemberField label="Yangi mas’ul" noneLabel="Istalgan xodim" field="toUserId" config={triggerConfig} setConfig={setTriggerConfig} />
      </>
    )
  }

  return null
}
