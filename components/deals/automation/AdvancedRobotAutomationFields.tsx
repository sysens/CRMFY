"use client"

import type { ActionType, TriggerType } from "@/lib/types/automation"
import type { AutomationConfigRecord } from "./types"
import {
  BooleanSwitch,
  FieldsCsv,
  NumberField,
  SelectField,
  TextField,
  ValuesText,
  type SetConfig,
} from "./advancedAutomationFieldUtils"

const ADVANCED_ACTIONS = new Set<ActionType>([
  "get_task_information",
  "create_list_item",
  "update_list_item",
  "get_list_item_information",
  "calculate_math_operation",
  "update_variable",
  "create_spa_item",
  "update_spa_item",
  "get_spa_item_information",
  "delete_spa_item",
  "create_qr_code",
  "create_crm_item",
  "get_crm_item_information",
  "delete_generic_crm_item",
  "get_employee_information",
  "reserve_resource",
  "cancel_reservation",
  "generate_code",
])

const ADVANCED_TRIGGERS = new Set<TriggerType>([
  "qr_code_used",
  "resource_reserved",
  "crm_form_submitted",
  "customer_meeting_recorded",
  "returning_customer",
])

export function isAdvancedRobotAction(actionType: ActionType | null | undefined): actionType is ActionType {
  return Boolean(actionType && ADVANCED_ACTIONS.has(actionType))
}

export function AdvancedRobotActionFields({
  actionType,
  config,
  setActionConfig,
}: {
  actionType: ActionType | null | undefined
  config: AutomationConfigRecord
  setActionConfig: SetConfig
}) {
  if (!actionType) return null

  if (actionType === "get_task_information") {
    return (
      <>
        <SelectField label="Qaysi vazifa" field="taskReference" config={config} setConfig={setActionConfig} options={[["latest_for_deal", "Bitimdagi oxirgi vazifa"], ["by_id", "Aniq vazifa ID"]]} />
        <TextField label="Vazifa ID" field="taskId" config={config} setConfig={setActionConfig} />
        <FieldsCsv config={config} setConfig={setActionConfig} />
        <BooleanSwitch label="Timeline’ga yozish" field="writeToTimeline" config={config} setConfig={setActionConfig} />
      </>
    )
  }

  if (actionType === "create_list_item" || actionType === "update_list_item" || actionType === "get_list_item_information") {
    return (
      <>
        <TextField label="Ro‘yxat kaliti" field="listKey" config={config} setConfig={setActionConfig} />
        <TextField label="Element kaliti" field="itemKey" config={config} setConfig={setActionConfig} />
        <TextField label="Tafsilot turi" field="detailsType" config={config} setConfig={setActionConfig} />
        {actionType === "get_list_item_information" ? (
          <>
            <FieldsCsv config={config} setConfig={setActionConfig} />
            <BooleanSwitch label="Timeline’ga yozish" field="writeToTimeline" config={config} setConfig={setActionConfig} />
          </>
        ) : (
          <ValuesText label="Element maydonlari" config={config} setConfig={setActionConfig} />
        )}
      </>
    )
  }

  if (actionType === "calculate_math_operation") {
    return (
      <>
        <SelectField label="Amal" field="operation" config={config} setConfig={setActionConfig} options={[["add", "Qo‘shish"], ["subtract", "Ayirish"], ["multiply", "Ko‘paytirish"], ["divide", "Bo‘lish"]]} />
        <NumberField label="Chap qiymat" field="left" config={config} setConfig={setActionConfig} />
        <NumberField label="O‘ng qiymat" field="right" config={config} setConfig={setActionConfig} />
        <TextField label="Natija kaliti" field="resultKey" config={config} setConfig={setActionConfig} />
      </>
    )
  }

  if (actionType === "update_variable") {
    return (
      <>
        <TextField label="O‘zgaruvchi nomi" field="name" config={config} setConfig={setActionConfig} />
        <TextField label="Qiymat" field="value" config={config} setConfig={setActionConfig} />
      </>
    )
  }

  if (actionType === "create_spa_item" || actionType === "update_spa_item" || actionType === "get_spa_item_information" || actionType === "delete_spa_item") {
    return (
      <>
        <TextField label="SPA turi" field="spaType" config={config} setConfig={setActionConfig} />
        <TextField label="Element kaliti" field="itemKey" config={config} setConfig={setActionConfig} />
        {actionType === "create_spa_item" ? <TextField label="Element nomi shabloni" field="titleTemplate" config={config} setConfig={setActionConfig} /> : null}
        {actionType === "get_spa_item_information" ? (
          <>
            <FieldsCsv config={config} setConfig={setActionConfig} />
            <BooleanSwitch label="Timeline’ga yozish" field="writeToTimeline" config={config} setConfig={setActionConfig} />
          </>
        ) : actionType === "delete_spa_item" ? (
          <p className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200 md:col-span-2">SPA element soft-delete qilinadi, bazadan fizik o‘chmaydi.</p>
        ) : (
          <ValuesText label="SPA maydonlari" config={config} setConfig={setActionConfig} />
        )}
      </>
    )
  }

  if (actionType === "create_qr_code") {
    return (
      <>
        <TextField label="Maqsad" field="purpose" config={config} setConfig={setActionConfig} />
        <TextField label="QR label shabloni" field="labelTemplate" config={config} setConfig={setActionConfig} />
        <TextField label="Kod prefiksi" field="codePrefix" config={config} setConfig={setActionConfig} />
      </>
    )
  }

  if (actionType === "create_crm_item") {
    return (
      <>
        <SelectField label="CRM elementi" field="entityType" config={config} setConfig={setActionConfig} options={[["deal", "Bitim"], ["lead", "Lid"]]} />
        <TextField label="Nomi shabloni" field="titleTemplate" config={config} setConfig={setActionConfig} />
        <TextField label="Maqsad voronka ID" field="targetPipelineId" config={config} setConfig={setActionConfig} />
        <TextField label="Maqsad bosqich ID" field="targetStageId" config={config} setConfig={setActionConfig} />
        <TextField label="Mas’ul user ID" field="ownerId" config={config} setConfig={setActionConfig} />
        <ValuesText label="Qo‘shimcha maydonlar" config={config} setConfig={setActionConfig} />
      </>
    )
  }

  if (actionType === "get_crm_item_information" || actionType === "delete_generic_crm_item") {
    return (
      <>
        <SelectField label="CRM elementi" field="entityType" config={config} setConfig={setActionConfig} options={[["deal", "Bitim"], ["lead", "Lid"], ["contact", "Kontakt"]]} />
        <TextField label="Element ID" field="entityId" config={config} setConfig={setActionConfig} />
        {actionType === "get_crm_item_information" ? (
          <>
            <FieldsCsv config={config} setConfig={setActionConfig} />
            <BooleanSwitch label="Timeline’ga yozish" field="writeToTimeline" config={config} setConfig={setActionConfig} />
          </>
        ) : (
          <p className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200 md:col-span-2">CRM elementi soft-delete qilinadi, fizik o‘chmaydi.</p>
        )}
      </>
    )
  }

  if (actionType === "get_employee_information") {
    return (
      <>
        <TextField label="User ID" field="userId" config={config} setConfig={setActionConfig} />
        <FieldsCsv config={config} setConfig={setActionConfig} />
        <BooleanSwitch label="Timeline’ga yozish" field="writeToTimeline" config={config} setConfig={setActionConfig} />
      </>
    )
  }

  if (actionType === "reserve_resource" || actionType === "cancel_reservation") {
    return (
      <>
        <TextField label="Resurs kaliti" field="resourceKey" config={config} setConfig={setActionConfig} />
        <TextField label="Bandlik kaliti" field="reservationKey" config={config} setConfig={setActionConfig} />
        {actionType === "reserve_resource" ? (
          <>
            <NumberField label="Boshlanishi, daqiqadan keyin" field="startsInMinutes" config={config} setConfig={setActionConfig} />
            <NumberField label="Davomiyligi, daqiqa" field="durationMinutes" config={config} setConfig={setActionConfig} />
            <TextField label="Izoh shabloni" field="noteTemplate" config={config} setConfig={setActionConfig} />
          </>
        ) : (
          <TextField label="Bekor qilish sababi" field="reason" config={config} setConfig={setActionConfig} />
        )}
      </>
    )
  }

  if (actionType === "generate_code") {
    return (
      <>
        <TextField label="Kod prefiksi" field="codePrefix" config={config} setConfig={setActionConfig} />
        <NumberField label="Uzunligi" field="length" config={config} setConfig={setActionConfig} />
        <SelectField label="Alfavit" field="alphabet" config={config} setConfig={setActionConfig} options={[["numeric", "Raqamli"], ["alphanumeric", "Raqam va harf"]]} />
        <TextField label="Natija kaliti" field="resultKey" config={config} setConfig={setActionConfig} />
      </>
    )
  }

  return null
}

export function AdvancedRobotTriggerFields({
  triggerType,
  triggerConfig,
  setTriggerConfig,
}: {
  triggerType: TriggerType
  triggerConfig: AutomationConfigRecord
  setTriggerConfig: SetConfig
}) {
  if (!ADVANCED_TRIGGERS.has(triggerType)) return null
  if (triggerType === "qr_code_used") {
    return (
      <>
        <TextField label="QR kod ID" field="qrCodeId" config={triggerConfig} setConfig={setTriggerConfig} />
        <TextField label="Maqsad" field="purpose" config={triggerConfig} setConfig={setTriggerConfig} />
      </>
    )
  }
  if (triggerType === "resource_reserved") {
    return (
      <>
        <TextField label="Bandlik ID" field="reservationId" config={triggerConfig} setConfig={setTriggerConfig} />
        <TextField label="Resurs kaliti" field="resourceKey" config={triggerConfig} setConfig={setTriggerConfig} />
      </>
    )
  }
  if (triggerType === "crm_form_submitted") {
    return (
      <>
        <TextField label="Forma ID" field="formId" config={triggerConfig} setConfig={setTriggerConfig} />
        <TextField label="Manba" field="source" config={triggerConfig} setConfig={setTriggerConfig} />
      </>
    )
  }
  if (triggerType === "customer_meeting_recorded") {
    return (
      <>
        <TextField label="Uchrashuv ID" field="meetingId" config={triggerConfig} setConfig={setTriggerConfig} />
        <TextField label="Xodim user ID" field="userId" config={triggerConfig} setConfig={setTriggerConfig} />
      </>
    )
  }
  return (
    <>
      <TextField label="Kontakt ID" field="contactId" config={triggerConfig} setConfig={setTriggerConfig} />
      <NumberField label="Oldingi bitimlar soni" field="minPreviousDeals" config={triggerConfig} setConfig={setTriggerConfig} />
    </>
  )
}
