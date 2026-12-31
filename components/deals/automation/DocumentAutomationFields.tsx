"use client"

import type { ActionType, TriggerType } from "@/lib/types/automation"
import type { AutomationConfigRecord } from "./types"
import { BooleanSwitch, CommaListField, SelectField, TextAreaField, TextField, type SetConfig } from "./advancedAutomationFieldUtils"
import { isDocumentTrigger } from "./documentAutomationFieldUtils"

export { isDocumentAction, isDocumentTrigger } from "./documentAutomationFieldUtils"

function DocumentTemplateFields({
  config,
  setActionConfig,
  showDelivery,
}: {
  config: AutomationConfigRecord
  setActionConfig: SetConfig
  showDelivery: boolean
}) {
  return (
    <>
      <TextField label="Shablon ID" field="templateId" config={config} setConfig={setActionConfig} placeholder="Ixtiyoriy" />
      <TextField label="Shablon nomi" field="templateName" config={config} setConfig={setActionConfig} placeholder="Masalan: Shartnoma" />
      <TextField label="Hujjat nomi shabloni" field="titleTemplate" config={config} setConfig={setActionConfig} placeholder="{{deal.title}} shartnomasi" />
      <TextField label="Fayl nomi shabloni" field="fileNameTemplate" config={config} setConfig={setActionConfig} placeholder="{{deal.id}}.pdf" />
      <TextAreaField
        label="Hujjat matni"
        field="contentTemplate"
        config={config}
        setConfig={setActionConfig}
        placeholder="Tokenlar: {{deal.title}}, {{contact.name}}, {{contact.phone}}"
      />
      <TextAreaField
        label="Qo‘shimcha maydonlar"
        field="fieldsText"
        config={config}
        setConfig={setActionConfig}
        placeholder={"contractNumber=123\namount={{deal.value}}"}
      />
      <BooleanSwitch label="Ochiq ko‘rish/imzolash havolasi" field="createPublicLink" fallback={showDelivery} config={config} setConfig={setActionConfig} />
      {showDelivery ? (
        <>
          <SelectField
            label="Yuborish usuli"
            field="deliveryMethod"
            config={config}
            setConfig={setActionConfig}
            options={[["auto", "Avtomatik"], ["email", "Email"], ["sms", "SMS"]]}
          />
          <TextField label="Jo‘natuvchi F.I.Sh." field="senderFullName" config={config} setConfig={setActionConfig} placeholder="Ixtiyoriy" />
          <TextField label="Mijoz emaili" field="recipientEmail" config={config} setConfig={setActionConfig} placeholder="Bo‘sh bo‘lsa kontakt emailidan olinadi" />
          <TextField label="Mijoz telefoni" field="recipientPhone" config={config} setConfig={setActionConfig} placeholder="Bo‘sh bo‘lsa kontakt telefonidan olinadi" />
        </>
      ) : (
        <>
          <BooleanSwitch label="PDF tayyor bo‘lishini kutish" field="waitForPdf" config={config} setConfig={setActionConfig} />
          <BooleanSwitch label="Imzo va muhr ma’lumotlari bilan" field="withSignatureAndStamp" config={config} setConfig={setActionConfig} />
        </>
      )}
    </>
  )
}

export function DocumentActionFields({
  actionType,
  config,
  setActionConfig,
}: {
  actionType: ActionType | null | undefined
  config: AutomationConfigRecord
  setActionConfig: SetConfig
}) {
  if (actionType === "send_document_for_signature") {
    return <DocumentTemplateFields config={config} setActionConfig={setActionConfig} showDelivery />
  }

  if (actionType === "create_document") {
    return <DocumentTemplateFields config={config} setActionConfig={setActionConfig} showDelivery={false} />
  }

  if (actionType === "update_entity_details") {
    return (
      <>
        <EntityDetailsCommonFields config={config} setActionConfig={setActionConfig} />
        <TextAreaField
          label="Tafsilot qiymatlari"
          field="valuesText"
          config={config}
          setConfig={setActionConfig}
          placeholder={"companyName=Grant Edu\npassport=AA1234567"}
        />
      </>
    )
  }

  if (actionType === "get_entity_details_values") {
    return (
      <>
        <EntityDetailsCommonFields config={config} setActionConfig={setActionConfig} />
        <CommaListField label="Olinadigan maydonlar" field="fields" config={config} setConfig={setActionConfig} placeholder="companyName, passport" />
        <BooleanSwitch label="Bitim tarixiga yozish" field="writeToTimeline" fallback className="pt-7" config={config} setConfig={setActionConfig} />
      </>
    )
  }

  return null
}

function EntityDetailsCommonFields({ config, setActionConfig }: { config: AutomationConfigRecord; setActionConfig: SetConfig }) {
  return (
    <>
      <SelectField label="CRM elementi" field="entityType" config={config} setConfig={setActionConfig} options={[["contact", "Kontakt"], ["deal", "Bitim"]]} />
      <TextField label="Tafsilot turi" field="detailsType" config={config} setConfig={setActionConfig} placeholder="primary" />
    </>
  )
}

export function DocumentTriggerFields({
  triggerType,
  triggerConfig,
  setTriggerConfig,
}: {
  triggerType: TriggerType
  triggerConfig: AutomationConfigRecord
  setTriggerConfig: SetConfig
}) {
  if (!isDocumentTrigger(triggerType)) return null

  return (
    <>
      <TextField label="Shablon ID" field="templateId" config={triggerConfig} setConfig={setTriggerConfig} placeholder="Ixtiyoriy" />
      <TextField label="Hujjat ID" field="documentId" config={triggerConfig} setConfig={setTriggerConfig} placeholder="Ixtiyoriy" />
    </>
  )
}
