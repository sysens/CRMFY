"use client"

import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import type { ActionType, TriggerType } from "@/lib/types/automation"
import type { AutomationConfigRecord, AutomationConfigValue } from "./types"
import {
  isDeliveryAction,
  isDeliveryTrigger,
  parseCommaSeparatedList,
  readBoolean,
  readString,
  readStringArray,
} from "./deliveryAutomationFieldUtils"

export { isDeliveryAction, isDeliveryTrigger } from "./deliveryAutomationFieldUtils"

type SetConfig = (key: string, value: AutomationConfigValue) => void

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
      <div className="space-y-2 md:col-span-2">
        <Label>Olinadigan maydonlar</Label>
        <Input
          value={readStringArray(config, "fields").join(", ")}
          onChange={(event) => setActionConfig("fields", parseCommaSeparatedList(event.target.value))}
          placeholder="title, valueCents, serviceType, education, paymentLink"
        />
      </div>
      <div className="flex items-center gap-2 pt-2">
        <Switch
          checked={readBoolean(config, "includePaymentProducts", true)}
          onCheckedChange={(checked) => setActionConfig("includePaymentProducts", checked)}
        />
        <span className="text-sm text-neutral-500 dark:text-neutral-400">Payment link mahsulotlarini qo‘shish</span>
      </div>
      <div className="flex items-center gap-2 pt-2">
        <Switch
          checked={readBoolean(config, "includeEducationContext", true)}
          onCheckedChange={(checked) => setActionConfig("includeEducationContext", checked)}
        />
        <span className="text-sm text-neutral-500 dark:text-neutral-400">Universitet/fakultet/dastur ma’lumotlarini qo‘shish</span>
      </div>
      <div className="flex items-center gap-2 pt-2">
        <Switch
          checked={readBoolean(config, "writeToTimeline", true)}
          onCheckedChange={(checked) => setActionConfig("writeToTimeline", checked)}
        />
        <span className="text-sm text-neutral-500 dark:text-neutral-400">Timeline’ga yozish</span>
      </div>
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
      <div className="space-y-2">
        <Label>Delivery holati</Label>
        <Select value={readString(triggerConfig, "status") || "delivered"} onValueChange={(value) => setTriggerConfig("status", value)}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="delivered">Yetkazildi</SelectItem>
            <SelectItem value="shipped">Jo‘natildi</SelectItem>
            <SelectItem value="in_transit">Yo‘lda</SelectItem>
            <SelectItem value="processing">Jarayonda</SelectItem>
            <SelectItem value="cancelled">Bekor qilindi</SelectItem>
            <SelectItem value="failed">Xatolik</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label>Delivery ID</Label>
        <Input value={readString(triggerConfig, "deliveryId")} onChange={(event) => setTriggerConfig("deliveryId", event.target.value)} />
      </div>
      <div className="space-y-2">
        <Label>Manba ID</Label>
        <Input value={readString(triggerConfig, "sourceId")} onChange={(event) => setTriggerConfig("sourceId", event.target.value)} />
      </div>
      <div className="space-y-2">
        <Label>Tracking raqami</Label>
        <Input
          value={readString(triggerConfig, "trackingNumber")}
          onChange={(event) => setTriggerConfig("trackingNumber", event.target.value)}
        />
      </div>
      <div className="space-y-2">
        <Label>Delivery service</Label>
        <Input
          value={readString(triggerConfig, "deliveryService")}
          onChange={(event) => setTriggerConfig("deliveryService", event.target.value)}
          placeholder="DHL, Yandex, UzPost..."
        />
      </div>
      <div className="space-y-2">
        <Label>Provider</Label>
        <Input value={readString(triggerConfig, "provider")} onChange={(event) => setTriggerConfig("provider", event.target.value)} />
      </div>
    </>
  )
}
