"use client"

import type { ActionType, TriggerType } from "@/lib/types/automation"
import type { AutomationConfigRecord } from "./types"
import { BooleanSwitch, CommaListField, SelectField, TextField, type SetConfig } from "./advancedAutomationFieldUtils"
import { isDeliveryTrigger } from "./deliveryAutomationFieldUtils"

export { isDeliveryAction, isDeliveryTrigger } from "./deliveryAutomationFieldUtils"

export function DeliveryActionFields({
  actionType,
  config,
  setActionConfig,
}: {
  actionType: ActionType | null | undefined
  config: AutomationConfigRecord
  setActionConfig: SetConfig
}) {
  if (actionType !== "get_product_item_information") return null

  return (
    <>
      <div className="md:col-span-2">
        <CommaListField
          label="Olinadigan maydonlar"
          field="fields"
          config={config}
          setConfig={setActionConfig}
          placeholder="title, valueCents, serviceType, education, paymentLink"
        />
      </div>
      <BooleanSwitch label="To‘lov havolasidagi mahsulotlarni qo‘shish" field="includePaymentProducts" fallback config={config} setConfig={setActionConfig} />
      <BooleanSwitch label="Universitet/fakultet/dastur ma’lumotlarini qo‘shish" field="includeEducationContext" fallback config={config} setConfig={setActionConfig} />
      <BooleanSwitch label="Bitim tarixiga yozish" field="writeToTimeline" fallback config={config} setConfig={setActionConfig} />
    </>
  )
}

export function DeliveryTriggerFields({
  triggerType,
  triggerConfig,
  setTriggerConfig,
}: {
  triggerType: TriggerType
  triggerConfig: AutomationConfigRecord
  setTriggerConfig: SetConfig
}) {
  if (!isDeliveryTrigger(triggerType)) return null

  return (
    <>
      <SelectField
        label="Yetkazib berish holati"
        field="status"
        config={triggerConfig}
        setConfig={setTriggerConfig}
        options={[
          ["delivered", "Yetkazildi"],
          ["shipped", "Jo‘natildi"],
          ["in_transit", "Yo‘lda"],
          ["processing", "Jarayonda"],
          ["cancelled", "Bekor qilindi"],
          ["failed", "Xatolik"],
        ]}
      />
      <TextField label="Yetkazib berish ID" field="deliveryId" config={triggerConfig} setConfig={setTriggerConfig} />
      <TextField label="Manba ID" field="sourceId" config={triggerConfig} setConfig={setTriggerConfig} />
      <TextField label="Kuzatuv raqami" field="trackingNumber" config={triggerConfig} setConfig={setTriggerConfig} />
      <TextField label="Yetkazib berish xizmati" field="deliveryService" config={triggerConfig} setConfig={setTriggerConfig} placeholder="DHL, Yandex, UzPost..." />
      <TextField label="Tizim" field="provider" config={triggerConfig} setConfig={setTriggerConfig} />
    </>
  )
}
