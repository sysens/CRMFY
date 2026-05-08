"use client"

import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import type { ActionType, TriggerType } from "@/lib/types/automation"
import type { AutomationConfigRecord, AutomationConfigValue } from "./types"
import {
  isPaymentAction,
  isPaymentTrigger,
  parseCommaSeparatedList,
  readBoolean,
  readString,
  readStringArray,
} from "./paymentAutomationFieldUtils"

export { isPaymentAction, isPaymentTrigger } from "./paymentAutomationFieldUtils"

type SetConfig = (key: string, value: AutomationConfigValue) => void

function CurrencyAmountFields({ config, setActionConfig }: { config: AutomationConfigRecord; setActionConfig: SetConfig }) {
  return (
    <>
      <div className="space-y-2">
        <Label>Summa, cent/tiyin</Label>
        <Input
          type="number"
          min={0}
          value={readString(config, "amountCents")}
          onChange={(event) => setActionConfig("amountCents", Number.parseInt(event.target.value || "0", 10))}
        />
      </div>
      <div className="space-y-2">
        <Label>Valyuta</Label>
        <Input
          value={readString(config, "currency") || "USD"}
          onChange={(event) => setActionConfig("currency", event.target.value.toUpperCase())}
          placeholder="USD"
        />
      </div>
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
        <div className="space-y-2">
          <Label>Havola nomi shabloni</Label>
          <Input
            value={readString(config, "titleTemplate")}
            onChange={(event) => setActionConfig("titleTemplate", event.target.value)}
            placeholder="{{deal.title}} uchun to‘lov"
          />
        </div>
        <div className="space-y-2">
          <Label>Manba turi</Label>
          <Select value={readString(config, "sourceType") || "order"} onValueChange={(value) => setActionConfig("sourceType", value)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="order">Order</SelectItem>
              <SelectItem value="invoice">Invoice</SelectItem>
              <SelectItem value="payment_link">Payment link</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <CurrencyAmountFields config={config} setActionConfig={setActionConfig} />
        <div className="space-y-2 md:col-span-2">
          <Label>Tavsif shabloni</Label>
          <Textarea
            value={readString(config, "descriptionTemplate")}
            onChange={(event) => setActionConfig("descriptionTemplate", event.target.value)}
            placeholder="Mijoz ko‘radigan qisqa izoh"
          />
        </div>
        <div className="space-y-2 md:col-span-2">
          <Label>Mahsulot/xizmatlar</Label>
          <Textarea
            value={readString(config, "productsText")}
            onChange={(event) => setActionConfig("productsText", event.target.value)}
            placeholder={"Xizmat=100000\nKonsultatsiya=50000"}
          />
        </div>
        <div className="space-y-2">
          <Label>Manba ID</Label>
          <Input
            value={readString(config, "sourceId")}
            onChange={(event) => setActionConfig("sourceId", event.target.value)}
            placeholder="Ixtiyoriy"
          />
        </div>
        <div className="space-y-2">
          <Label>Muddati, daqiqa</Label>
          <Input
            type="number"
            min={1}
            value={readString(config, "expiresInMinutes")}
            onChange={(event) => setActionConfig("expiresInMinutes", Number.parseInt(event.target.value || "0", 10))}
            placeholder="Ixtiyoriy"
          />
        </div>
        <div className="flex items-center gap-2 pt-2">
          <Switch
            checked={readBoolean(config, "autoCreatePaymentLink", true)}
            onCheckedChange={(checked) => setActionConfig("autoCreatePaymentLink", checked)}
          />
          <span className="text-sm text-neutral-500 dark:text-neutral-400">Havolani avtomatik yaratish</span>
        </div>
        <div className="flex items-center gap-2 pt-2">
          <Switch
            checked={readBoolean(config, "createPublicLink", true)}
            onCheckedChange={(checked) => setActionConfig("createPublicLink", checked)}
          />
          <span className="text-sm text-neutral-500 dark:text-neutral-400">Public to‘lov havolasi</span>
        </div>
      </>
    )
  }

  if (actionType === "process_auto_payment") {
    return (
      <>
        <CurrencyAmountFields config={config} setActionConfig={setActionConfig} />
        <div className="space-y-2">
          <Label>Provider</Label>
          <Input
            value={readString(config, "provider")}
            onChange={(event) => setActionConfig("provider", event.target.value)}
            placeholder="stripe, payme, click..."
          />
        </div>
        <div className="space-y-2">
          <Label>Payment method token</Label>
          <Input
            value={readString(config, "paymentMethodToken")}
            onChange={(event) => setActionConfig("paymentMethodToken", event.target.value)}
            placeholder="Provider tokeni"
          />
        </div>
        <div className="space-y-2 md:col-span-2">
          <Label>To‘lov izohi</Label>
          <Textarea
            value={readString(config, "descriptionTemplate")}
            onChange={(event) => setActionConfig("descriptionTemplate", event.target.value)}
          />
        </div>
      </>
    )
  }

  if (actionType === "get_payment_information") {
    return (
      <>
        <div className="space-y-2">
          <Label>Manba turi</Label>
          <Select value={readString(config, "sourceType") || "order"} onValueChange={(value) => setActionConfig("sourceType", value)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="order">Order</SelectItem>
              <SelectItem value="invoice">Invoice</SelectItem>
              <SelectItem value="payment_link">Payment link</SelectItem>
              <SelectItem value="auto_payment">Auto payment</SelectItem>
              <SelectItem value="resource">Resource</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label>Olinadigan maydonlar</Label>
          <Input
            value={readStringArray(config, "fields").join(", ")}
            onChange={(event) => setActionConfig("fields", parseCommaSeparatedList(event.target.value))}
            placeholder="status, amountCents, currency"
          />
        </div>
        <div className="space-y-2">
          <Label>Payment ID</Label>
          <Input value={readString(config, "paymentId")} onChange={(event) => setActionConfig("paymentId", event.target.value)} />
        </div>
        <div className="space-y-2">
          <Label>Payment link ID</Label>
          <Input value={readString(config, "paymentLinkId")} onChange={(event) => setActionConfig("paymentLinkId", event.target.value)} />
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

  if (actionType === "create_payment_resource") {
    return (
      <>
        <div className="space-y-2">
          <Label>Yaratiladigan obyekt</Label>
          <Select
            value={readString(config, "resourceType") || "invoice"}
            onValueChange={(value) => setActionConfig("resourceType", value)}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="invoice">Invoice</SelectItem>
              <SelectItem value="estimate">Estimate</SelectItem>
              <SelectItem value="order">Order</SelectItem>
              <SelectItem value="document">Document</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label>Nomi shabloni</Label>
          <Input
            value={readString(config, "titleTemplate")}
            onChange={(event) => setActionConfig("titleTemplate", event.target.value)}
          />
        </div>
        <CurrencyAmountFields config={config} setActionConfig={setActionConfig} />
        <div className="space-y-2 md:col-span-2">
          <Label>Manbadan olinadigan maydonlar</Label>
          <Textarea
            value={readString(config, "sourceFieldsText")}
            onChange={(event) => setActionConfig("sourceFieldsText", event.target.value)}
            placeholder={"dealId={{deal.id}}\namount={{deal.valueCents}}"}
          />
        </div>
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
      <div className="space-y-2">
        <Label>Payment ID</Label>
        <Input value={readString(triggerConfig, "paymentId")} onChange={(event) => setTriggerConfig("paymentId", event.target.value)} />
      </div>
      <div className="space-y-2">
        <Label>Payment link ID</Label>
        <Input
          value={readString(triggerConfig, "paymentLinkId")}
          onChange={(event) => setTriggerConfig("paymentLinkId", event.target.value)}
        />
      </div>
      <div className="space-y-2">
        <Label>Manba ID</Label>
        <Input value={readString(triggerConfig, "sourceId")} onChange={(event) => setTriggerConfig("sourceId", event.target.value)} />
      </div>
      <div className="space-y-2">
        <Label>Minimal summa, cent/tiyin</Label>
        <Input
          type="number"
          min={0}
          value={readString(triggerConfig, "minAmountCents")}
          onChange={(event) => setTriggerConfig("minAmountCents", Number.parseInt(event.target.value || "0", 10))}
        />
      </div>
      <div className="space-y-2">
        <Label>Valyuta</Label>
        <Input value={readString(triggerConfig, "currency")} onChange={(event) => setTriggerConfig("currency", event.target.value.toUpperCase())} />
      </div>
    </>
  )
}
