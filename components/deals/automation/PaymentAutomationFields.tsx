"use client"

import type { ActionType, TriggerType } from "@/lib/types/automation"
import type { AutomationConfigRecord } from "./types"
import {
  BooleanSwitch,
  CommaListField,
  MoneyField,
  NumberField,
  PricedLinesField,
  SelectField,
  TextAreaField,
  TextField,
  type SetConfig,
} from "./advancedAutomationFieldUtils"
import { isPaymentTrigger } from "./paymentAutomationFieldUtils"

export { isPaymentAction, isPaymentTrigger } from "./paymentAutomationFieldUtils"

function CurrencyField({ config, placeholder, setConfig }: { config: AutomationConfigRecord; placeholder?: string; setConfig: SetConfig }) {
  return (
    <TextField
      label="Valyuta"
      field="currency"
      config={config}
      setConfig={(key, value) => setConfig(key, String(value).toUpperCase())}
      placeholder={placeholder}
    />
  )
}

function CurrencyAmountFields({ config, setActionConfig }: { config: AutomationConfigRecord; setActionConfig: SetConfig }) {
  return (
    <>
      <MoneyField label="Summa (0 bo‘lsa, bitim summasi)" field="amountCents" config={config} setConfig={setActionConfig} />
      <CurrencyField config={config} setConfig={setActionConfig} placeholder="Bitim valyutasi" />
    </>
  )
}

export function PaymentActionFields({
  actionType,
  config,
  setActionConfig,
}: {
  actionType: ActionType | null | undefined
  config: AutomationConfigRecord
  setActionConfig: SetConfig
}) {
  if (actionType === "create_payment_link") {
    return (
      <>
        <TextField label="Havola nomi shabloni" field="titleTemplate" config={config} setConfig={setActionConfig} placeholder="{{deal.title}} uchun to‘lov" />
        <SelectField
          label="Manba turi"
          field="sourceType"
          config={config}
          setConfig={setActionConfig}
          options={[["order", "Buyurtma"], ["invoice", "Hisob"], ["payment_link", "To‘lov havolasi"]]}
        />
        <CurrencyAmountFields config={config} setActionConfig={setActionConfig} />
        <TextAreaField label="Tavsif shabloni" field="descriptionTemplate" config={config} setConfig={setActionConfig} placeholder="Mijoz ko‘radigan qisqa izoh" />
        <PricedLinesField
          label="Mahsulot/xizmatlar (nomi=narxi)"
          field="productsText"
          config={config}
          setConfig={setActionConfig}
          placeholder={"Xizmat=1000\nKonsultatsiya=500"}
        />
        <TextField label="Manba ID" field="sourceId" config={config} setConfig={setActionConfig} placeholder="Ixtiyoriy" />
        <NumberField label="Muddati, daqiqa" field="expiresInMinutes" min={1} config={config} setConfig={setActionConfig} placeholder="Ixtiyoriy" />
        <BooleanSwitch label="Havolani avtomatik yaratish" field="autoCreatePaymentLink" fallback config={config} setConfig={setActionConfig} />
        <BooleanSwitch label="Ochiq to‘lov havolasi" field="createPublicLink" fallback config={config} setConfig={setActionConfig} />
      </>
    )
  }

  if (actionType === "process_auto_payment") {
    return (
      <>
        <CurrencyAmountFields config={config} setActionConfig={setActionConfig} />
        <TextField label="To‘lov tizimi" field="provider" config={config} setConfig={setActionConfig} placeholder="stripe, payme, click..." />
        <TextField label="To‘lov usuli tokeni" field="paymentMethodToken" config={config} setConfig={setActionConfig} placeholder="To‘lov tizimi bergan token" />
        <TextAreaField label="To‘lov izohi" field="descriptionTemplate" config={config} setConfig={setActionConfig} />
      </>
    )
  }

  if (actionType === "get_payment_information") {
    return (
      <>
        <SelectField
          label="Manba turi"
          field="sourceType"
          config={config}
          setConfig={setActionConfig}
          options={[
            ["order", "Buyurtma"],
            ["invoice", "Hisob"],
            ["payment_link", "To‘lov havolasi"],
            ["auto_payment", "Avtomatik to‘lov"],
            ["resource", "Tayyor manba"],
          ]}
        />
        <CommaListField label="Olinadigan maydonlar" field="fields" config={config} setConfig={setActionConfig} placeholder="status, amountCents, currency" />
        <TextField label="To‘lov ID" field="paymentId" config={config} setConfig={setActionConfig} />
        <TextField label="To‘lov havolasi ID" field="paymentLinkId" config={config} setConfig={setActionConfig} />
        <BooleanSwitch label="Bitim tarixiga yozish" field="writeToTimeline" fallback config={config} setConfig={setActionConfig} />
      </>
    )
  }

  if (actionType === "create_payment_resource") {
    return (
      <>
        <SelectField
          label="Yaratiladigan obyekt"
          field="resourceType"
          config={config}
          setConfig={setActionConfig}
          options={[["invoice", "Hisob"], ["estimate", "Smeta"], ["order", "Buyurtma"], ["document", "Hujjat"]]}
        />
        <TextField label="Nomi shabloni" field="titleTemplate" config={config} setConfig={setActionConfig} />
        <CurrencyAmountFields config={config} setActionConfig={setActionConfig} />
        <TextAreaField
          label="Manbadan olinadigan maydonlar"
          field="sourceFieldsText"
          config={config}
          setConfig={setActionConfig}
          placeholder={"dealId={{deal.id}}\namount={{deal.value}}"}
        />
      </>
    )
  }

  return null
}

export function PaymentTriggerFields({
  triggerType,
  triggerConfig,
  setTriggerConfig,
}: {
  triggerType: TriggerType
  triggerConfig: AutomationConfigRecord
  setTriggerConfig: SetConfig
}) {
  if (!isPaymentTrigger(triggerType)) return null

  return (
    <>
      <TextField label="To‘lov ID" field="paymentId" config={triggerConfig} setConfig={setTriggerConfig} />
      <TextField label="To‘lov havolasi ID" field="paymentLinkId" config={triggerConfig} setConfig={setTriggerConfig} />
      <TextField label="Manba ID" field="sourceId" config={triggerConfig} setConfig={setTriggerConfig} />
      <MoneyField label="Minimal summa" field="minAmountCents" config={triggerConfig} setConfig={setTriggerConfig} />
      <CurrencyField config={triggerConfig} setConfig={setTriggerConfig} />
    </>
  )
}
