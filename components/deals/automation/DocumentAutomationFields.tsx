"use client"

import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import type { ActionType, TriggerType } from "@/lib/types/automation"
import type { AutomationConfigRecord, AutomationConfigValue } from "./types"
import {
  isDocumentAction,
  isDocumentTrigger,
  parseCommaSeparatedList,
  readBoolean,
  readString,
  readStringArray,
} from "./documentAutomationFieldUtils"

export { isDocumentAction, isDocumentTrigger } from "./documentAutomationFieldUtils"

type SetConfig = (key: string, value: AutomationConfigValue) => void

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
      <div className="space-y-2">
        <Label>Shablon ID</Label>
        <Input
          value={readString(config, "templateId")}
          onChange={(event) => setActionConfig("templateId", event.target.value)}
          placeholder="Ixtiyoriy"
        />
      </div>
      <div className="space-y-2">
        <Label>Shablon nomi</Label>
        <Input
          value={readString(config, "templateName")}
          onChange={(event) => setActionConfig("templateName", event.target.value)}
          placeholder="Masalan: Shartnoma"
        />
      </div>
      <div className="space-y-2">
        <Label>Hujjat nomi shabloni</Label>
        <Input
          value={readString(config, "titleTemplate")}
          onChange={(event) => setActionConfig("titleTemplate", event.target.value)}
          placeholder="{{deal.title}} shartnomasi"
        />
      </div>
      <div className="space-y-2">
        <Label>Fayl nomi shabloni</Label>
        <Input
          value={readString(config, "fileNameTemplate")}
          onChange={(event) => setActionConfig("fileNameTemplate", event.target.value)}
          placeholder="{{deal.id}}.pdf"
        />
      </div>
      <div className="space-y-2 md:col-span-2">
        <Label>Hujjat matni</Label>
        <Textarea
          value={readString(config, "contentTemplate")}
          onChange={(event) => setActionConfig("contentTemplate", event.target.value)}
          placeholder="Tokenlar: {{deal.title}}, {{contact.name}}, {{contact.phone}}"
        />
      </div>
      <div className="space-y-2 md:col-span-2">
        <Label>Qo‘shimcha maydonlar</Label>
        <Textarea
          value={readString(config, "fieldsText")}
          onChange={(event) => setActionConfig("fieldsText", event.target.value)}
          placeholder={"contractNumber=123\namount={{deal.valueCents}}"}
        />
      </div>
      <div className="flex items-center gap-2 pt-2">
        <Switch
          checked={readBoolean(config, "createPublicLink", showDelivery)}
          onCheckedChange={(checked) => setActionConfig("createPublicLink", checked)}
        />
        <span className="text-sm text-neutral-500 dark:text-neutral-400">Public ko‘rish/imzolash havolasi</span>
      </div>
      {showDelivery ? (
        <>
          <div className="space-y-2">
            <Label>Yuborish usuli</Label>
            <Select
              value={readString(config, "deliveryMethod") || "auto"}
              onValueChange={(value) => setActionConfig("deliveryMethod", value)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="auto">Avtomatik</SelectItem>
                <SelectItem value="email">Email</SelectItem>
                <SelectItem value="sms">SMS</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Jo‘natuvchi F.I.Sh.</Label>
            <Input
              value={readString(config, "senderFullName")}
              onChange={(event) => setActionConfig("senderFullName", event.target.value)}
              placeholder="Ixtiyoriy"
            />
          </div>
          <div className="space-y-2">
            <Label>Mijoz emaili</Label>
            <Input
              value={readString(config, "recipientEmail")}
              onChange={(event) => setActionConfig("recipientEmail", event.target.value)}
              placeholder="Bo‘sh bo‘lsa kontakt emailidan olinadi"
            />
          </div>
          <div className="space-y-2">
            <Label>Mijoz telefoni</Label>
            <Input
              value={readString(config, "recipientPhone")}
              onChange={(event) => setActionConfig("recipientPhone", event.target.value)}
              placeholder="Bo‘sh bo‘lsa kontakt telefonidan olinadi"
            />
          </div>
        </>
      ) : (
        <>
          <div className="flex items-center gap-2 pt-2">
            <Switch
              checked={readBoolean(config, "waitForPdf", false)}
              onCheckedChange={(checked) => setActionConfig("waitForPdf", checked)}
            />
            <span className="text-sm text-neutral-500 dark:text-neutral-400">PDF tayyor bo‘lishini kutish</span>
          </div>
          <div className="flex items-center gap-2 pt-2">
            <Switch
              checked={readBoolean(config, "withSignatureAndStamp", false)}
              onCheckedChange={(checked) => setActionConfig("withSignatureAndStamp", checked)}
            />
            <span className="text-sm text-neutral-500 dark:text-neutral-400">Imzo va muhr metadata bilan</span>
          </div>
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
        <div className="space-y-2 md:col-span-2">
          <Label>Tafsilot qiymatlari</Label>
          <Textarea
            value={readString(config, "valuesText")}
            onChange={(event) => setActionConfig("valuesText", event.target.value)}
            placeholder={"companyName=Grant Edu\npassport=AA1234567"}
          />
        </div>
      </>
    )
  }

  if (actionType === "get_entity_details_values") {
    return (
      <>
        <EntityDetailsCommonFields config={config} setActionConfig={setActionConfig} />
        <div className="space-y-2">
          <Label>Olinadigan maydonlar</Label>
          <Input
            value={readStringArray(config, "fields").join(", ")}
            onChange={(event) => setActionConfig("fields", parseCommaSeparatedList(event.target.value))}
            placeholder="companyName, passport"
          />
        </div>
        <div className="flex items-center gap-2 pt-7">
          <Switch
            checked={readBoolean(config, "writeToTimeline", true)}
            onCheckedChange={(checked) => setActionConfig("writeToTimeline", checked)}
          />
          <span className="text-sm text-neutral-500 dark:text-neutral-400">Timeline’ga yozish</span>
        </div>
      </>
    )
  }

  return null
}

function EntityDetailsCommonFields({ config, setActionConfig }: { config: AutomationConfigRecord; setActionConfig: SetConfig }) {
  return (
    <>
      <div className="space-y-2">
        <Label>CRM obyekt</Label>
        <Select
          value={readString(config, "entityType") || "contact"}
          onValueChange={(value) => setActionConfig("entityType", value)}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="contact">Kontakt</SelectItem>
            <SelectItem value="deal">Bitim</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label>Tafsilot turi</Label>
        <Input
          value={readString(config, "detailsType") || "primary"}
          onChange={(event) => setActionConfig("detailsType", event.target.value)}
        />
      </div>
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
      <div className="space-y-2">
        <Label>Shablon ID</Label>
        <Input
          value={readString(triggerConfig, "templateId")}
          onChange={(event) => setTriggerConfig("templateId", event.target.value)}
          placeholder="Ixtiyoriy"
        />
      </div>
      <div className="space-y-2">
        <Label>Hujjat ID</Label>
        <Input
          value={readString(triggerConfig, "documentId")}
          onChange={(event) => setTriggerConfig("documentId", event.target.value)}
          placeholder="Ixtiyoriy"
        />
      </div>
    </>
  )
}
