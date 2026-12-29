"use client"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { DeliveryActionFields, DeliveryTriggerFields, isDeliveryAction } from "./DeliveryAutomationFields"
import { DocumentActionFields, DocumentTriggerFields, isDocumentAction } from "./DocumentAutomationFields"
import { EmployeeAlertActionFields, isEmployeeAlertAction } from "./EmployeeAlertActionFields"
import { PaymentActionFields, PaymentTriggerFields, isPaymentAction } from "./PaymentAutomationFields"
import { CrmRobotActionFields, CrmRobotTriggerFields, isCrmRobotAction } from "./CrmRobotAutomationFields"
import { AdvancedRobotActionFields, AdvancedRobotTriggerFields, isAdvancedRobotAction } from "./AdvancedRobotAutomationFields"
import {
  appendTemplateToken,
  getAutomationTemplateTokens,
  getPrimaryTemplateField,
  type AutomationEntityType,
} from "./automationEntityContext"
import type { AutomationConfigRecord, AutomationConfigValue, AutomationDraft, AutomationStage } from "./types"

interface AutomationRuleFormProps {
  draft: AutomationDraft
  stage: AutomationStage
  saving: boolean
  onDraftChange: (draft: AutomationDraft) => void
  onCancel: () => void
  onSave: () => void
  /** Qaysi CRM elementi uchun robot: shablon tokenlari ro'yxati shunga bog'liq */
  entityType?: AutomationEntityType
}

function TemplateTokenPicker({
  entityType,
  fieldLabel,
  onInsert,
}: {
  entityType: AutomationEntityType
  fieldLabel: string
  onInsert: (token: string) => void
}) {
  const tokens = getAutomationTemplateTokens(entityType)

  return (
    <div className="space-y-2 md:col-span-2">
      <Label>Shablon tokenlari</Label>
      <div className="flex flex-wrap gap-1.5">
        {tokens.map((item) => (
          <Button
            key={item.token}
            type="button"
            variant="outline"
            size="sm"
            className="h-7 rounded-full px-2.5 font-mono text-[11px]"
            title={item.label}
            onClick={() => onInsert(item.token)}
          >
            {item.token}
          </Button>
        ))}
      </div>
      <p className="text-xs text-neutral-500 dark:text-neutral-400">
        Token bosilsa «{fieldLabel}» maydoniga qo‘shiladi. Robot ishlaganda token haqiqiy qiymat bilan almashtiriladi.
      </p>
    </div>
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

function updateConfig(config: AutomationConfigRecord, key: string, value: AutomationConfigValue): AutomationConfigRecord {
  return { ...config, [key]: value }
}

function parseCommaSeparatedList(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
}

export function AutomationRuleForm({
  draft,
  entityType = "deal",
  onCancel,
  onDraftChange,
  onSave,
  saving,
  stage,
}: AutomationRuleFormProps) {
  const config = draft.actionConfigJson
  const triggerConfig = draft.triggerConfigJson
  const primaryTemplateField = getPrimaryTemplateField(draft.actionType)
  const setActionConfig = (key: string, value: AutomationConfigValue) => {
    onDraftChange({ ...draft, actionConfigJson: updateConfig(config, key, value) })
  }
  const setTriggerConfig = (key: string, value: AutomationConfigValue) => {
    onDraftChange({ ...draft, triggerConfigJson: updateConfig(triggerConfig, key, value) })
  }

  return (
    <div className="bg-neutral-50 p-5 dark:bg-neutral-950">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-neutral-950 dark:text-neutral-50">{stage.name} bosqichi uchun sozlash</p>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Test rejimida SMS, email, webhook yoki kanal xabari real yuborilmaydi.
          </p>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <span className="text-neutral-500 dark:text-neutral-400">Faol</span>
          <Switch checked={draft.enabled} onCheckedChange={(enabled) => onDraftChange({ ...draft, enabled })} />
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label>Nomi</Label>
          <Input value={draft.name} onChange={(event) => onDraftChange({ ...draft, name: event.target.value })} />
        </div>
        <div className="space-y-2">
          <Label>Turi</Label>
          <Select value={draft.kind} onValueChange={(kind: AutomationDraft["kind"]) => onDraftChange({ ...draft, kind })}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="rule">Robot</SelectItem>
              <SelectItem value="trigger">Trigger</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {isEmployeeAlertAction(draft.actionType) ? (
          <EmployeeAlertActionFields actionType={draft.actionType} config={config} setActionConfig={setActionConfig} />
        ) : null}

        {isDocumentAction(draft.actionType) ? (
          <DocumentActionFields actionType={draft.actionType} config={config} setActionConfig={setActionConfig} />
        ) : null}

        {isPaymentAction(draft.actionType) ? (
          <PaymentActionFields actionType={draft.actionType} config={config} setActionConfig={setActionConfig} />
        ) : null}

        {isDeliveryAction(draft.actionType) ? (
          <DeliveryActionFields actionType={draft.actionType} config={config} setActionConfig={setActionConfig} />
        ) : null}

        {isCrmRobotAction(draft.actionType) ? (
          <CrmRobotActionFields actionType={draft.actionType} config={config} setActionConfig={setActionConfig} />
        ) : null}

        {isAdvancedRobotAction(draft.actionType) ? (
          <AdvancedRobotActionFields actionType={draft.actionType} config={config} setActionConfig={setActionConfig} />
        ) : null}

        {draft.actionType === "send_sms" ? (
          <>
            <div className="space-y-2">
              <Label>Telefon (ixtiyoriy)</Label>
              <Input
                value={readString(config, "phone")}
                onChange={(event) => setActionConfig("phone", event.target.value)}
                placeholder="Bo‘sh qoldirilsa — mijoz telefoni"
              />
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Bo‘sh qoldirilsa SMS mijoz telefoniga yuboriladi. Boshqa raqam yoki {"{{contact.phone}}"} kabi token kiritish mumkin.
              </p>
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label>SMS matni</Label>
              <Textarea value={readString(config, "body")} onChange={(event) => setActionConfig("body", event.target.value)} />
            </div>
          </>
        ) : null}

        {draft.actionType === "send_email" ? (
          <>
            <div className="space-y-2">
              <Label>Email</Label>
              <Input value={readString(config, "to")} onChange={(event) => setActionConfig("to", event.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Mavzu</Label>
              <Input value={readString(config, "subject")} onChange={(event) => setActionConfig("subject", event.target.value)} />
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label>Email matni</Label>
              <Textarea value={readString(config, "body")} onChange={(event) => setActionConfig("body", event.target.value)} />
            </div>
          </>
        ) : null}

        {draft.actionType === "send_webhook" ? (
          <div className="space-y-2 md:col-span-2">
            <Label>Webhook URL</Label>
            <Input value={readString(config, "url")} onChange={(event) => setActionConfig("url", event.target.value)} />
          </div>
        ) : null}

        {draft.actionType === "send_message" || draft.actionType === "add_timeline_comment" ? (
          <div className="space-y-2 md:col-span-2">
            <Label>{draft.actionType === "send_message" ? "Xabar matni" : "Izoh"}</Label>
            <Textarea
              value={readString(config, draft.actionType === "send_message" ? "body" : "comment")}
              onChange={(event) => setActionConfig(draft.actionType === "send_message" ? "body" : "comment", event.target.value)}
            />
          </div>
        ) : null}

        {draft.actionType === "send_whatsapp_message" ? (
          <>
            <div className="space-y-2 md:col-span-2">
              <Label>WhatsApp xabar matni</Label>
              <Textarea value={readString(config, "body")} onChange={(event) => setActionConfig("body", event.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Shablon nomi</Label>
              <Input
                value={readString(config, "templateName")}
                onChange={(event) => setActionConfig("templateName", event.target.value)}
                placeholder="Ixtiyoriy"
              />
            </div>
          </>
        ) : null}

        {draft.actionType === "make_call" ? (
          <>
            <div className="space-y-2">
              <Label>Telefon</Label>
              <Input
                value={readString(config, "phone")}
                onChange={(event) => setActionConfig("phone", event.target.value)}
                placeholder="Ixtiyoriy"
              />
            </div>
            <div className="space-y-2">
              <Label>Necha daqiqadan keyin</Label>
              <Input
                type="number"
                min={0}
                value={readString(config, "dueInMinutes")}
                onChange={(event) => setActionConfig("dueInMinutes", Number.parseInt(event.target.value || "0", 10))}
              />
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label>Qo‘ng‘iroq skripti</Label>
              <Textarea value={readString(config, "script")} onChange={(event) => setActionConfig("script", event.target.value)} />
            </div>
          </>
        ) : null}

        {draft.actionType === "create_task" ? (
          <>
            <div className="space-y-2">
              <Label>Vazifa nomi</Label>
              <Input
                value={readString(config, "title")}
                onChange={(event) => setActionConfig("title", event.target.value)}
                placeholder="Masalan: Mijoz bilan bog‘lanish"
              />
            </div>
            <div className="space-y-2">
              <Label>Vazifa turi</Label>
              <Select value={readString(config, "type") || "call"} onValueChange={(value) => setActionConfig("type", value)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="call">Qo‘ng‘iroq</SelectItem>
                  <SelectItem value="meet">Uchrashuv</SelectItem>
                  <SelectItem value="message">Xabar</SelectItem>
                  <SelectItem value="email">Email</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Necha daqiqadan keyin</Label>
              <Input
                type="number"
                min={0}
                value={readString(config, "dueInMinutes")}
                onChange={(event) => setActionConfig("dueInMinutes", Number.parseInt(event.target.value || "0", 10))}
              />
            </div>
            <div className="space-y-2">
              <Label>Eslatma, deadline’dan necha daqiqa oldin</Label>
              <Input
                type="number"
                min={0}
                value={readString(config, "reminderInMinutes")}
                onChange={(event) => setActionConfig("reminderInMinutes", Number.parseInt(event.target.value || "0", 10))}
              />
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label>Vazifa tavsifi</Label>
              <Textarea value={readString(config, "description")} onChange={(event) => setActionConfig("description", event.target.value)} />
            </div>
          </>
        ) : null}

        {draft.actionType === "complete_deal_tasks" ? (
          <>
            <div className="space-y-2">
              <Label>Vazifa turi</Label>
              <Select value={readString(config, "taskType") || "__all__"} onValueChange={(value) => setActionConfig("taskType", value === "__all__" ? null : value)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">Barcha turlar</SelectItem>
                  <SelectItem value="call">Qo‘ng‘iroq</SelectItem>
                  <SelectItem value="meet">Uchrashuv</SelectItem>
                  <SelectItem value="message">Xabar</SelectItem>
                  <SelectItem value="email">Email</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-2 pt-7">
              <Switch
                checked={readBoolean(config, "onlyAutomationTasks", true)}
                onCheckedChange={(checked) => setActionConfig("onlyAutomationTasks", checked)}
              />
              <span className="text-sm text-neutral-500 dark:text-neutral-400">Faqat robot yaratgan vazifalar</span>
            </div>
          </>
        ) : null}

        {draft.actionType === "schedule_activity" ? (
          <>
            <div className="space-y-2">
              <Label>Faoliyat nomi</Label>
              <Input value={readString(config, "title")} onChange={(event) => setActionConfig("title", event.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Faoliyat turi</Label>
              <Select value={readString(config, "type") || "meet"} onValueChange={(value) => setActionConfig("type", value)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="call">Qo‘ng‘iroq</SelectItem>
                  <SelectItem value="meet">Uchrashuv</SelectItem>
                  <SelectItem value="message">Xabar</SelectItem>
                  <SelectItem value="email">Email</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Necha daqiqadan keyin</Label>
              <Input
                type="number"
                min={0}
                value={readString(config, "dueInMinutes")}
                onChange={(event) => setActionConfig("dueInMinutes", Number.parseInt(event.target.value || "0", 10))}
              />
            </div>
            <div className="space-y-2">
              <Label>Eslatma, deadline’dan necha daqiqa oldin</Label>
              <Input
                type="number"
                min={0}
                value={readString(config, "reminderInMinutes")}
                onChange={(event) => setActionConfig("reminderInMinutes", Number.parseInt(event.target.value || "0", 10))}
              />
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label>Faoliyat tavsifi</Label>
              <Textarea value={readString(config, "description")} onChange={(event) => setActionConfig("description", event.target.value)} />
            </div>
          </>
        ) : null}

        {draft.actionType === "wait_delay" ? (
          <div className="space-y-2">
            <Label>Kutish vaqti, daqiqa</Label>
            <Input
              type="number"
              min={1}
              value={readString(config, "delayMinutes")}
              onChange={(event) => setActionConfig("delayMinutes", Number.parseInt(event.target.value || "1", 10))}
            />
          </div>
        ) : null}

        {draft.actionType === "assign_round_robin_online" ? (
          <>
            <div className="space-y-2">
              <Label>Rol nomi</Label>
              <Input value={readString(config, "roleName") || "Operator"} onChange={(event) => setActionConfig("roleName", event.target.value)} />
            </div>
            <div className="flex items-center gap-2 pt-7">
              <Switch checked={readBoolean(config, "requireOnline", true)} onCheckedChange={(checked) => setActionConfig("requireOnline", checked)} />
              <span className="text-sm text-neutral-500 dark:text-neutral-400">Faqat liniyadagi xodimlar</span>
            </div>
          </>
        ) : null}

        {primaryTemplateField ? (
          <TemplateTokenPicker
            entityType={entityType}
            fieldLabel={primaryTemplateField.label}
            onInsert={(token) =>
              setActionConfig(
                primaryTemplateField.key,
                appendTemplateToken(readString(config, primaryTemplateField.key), token)
              )
            }
          />
        ) : null}

        {draft.triggerType === "customer_message_keyword" ? (
          <>
            <div className="space-y-2 md:col-span-2">
              <Label>Kalit so‘zlar</Label>
              <Input
                value={readStringArray(triggerConfig, "keywords").join(", ")}
                onChange={(event) => setTriggerConfig("keywords", parseCommaSeparatedList(event.target.value))}
                placeholder="narx, kontrakt, to‘lov"
              />
            </div>
            <div className="space-y-2">
              <Label>Moslash tartibi</Label>
              <Select
                value={readString(triggerConfig, "matchMode") || "any"}
                onValueChange={(value) => setTriggerConfig("matchMode", value)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="any">Kamida bittasi</SelectItem>
                  <SelectItem value="all">Hammasi</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-2 pt-7">
              <Switch
                checked={readBoolean(triggerConfig, "caseSensitive", false)}
                onCheckedChange={(checked) => setTriggerConfig("caseSensitive", checked)}
              />
              <span className="text-sm text-neutral-500 dark:text-neutral-400">Katta-kichik harfni ajratish</span>
            </div>
          </>
        ) : null}

        {draft.triggerType === "chat_accept_timeout" ? (
          <div className="space-y-2">
            <Label>Javob kutish vaqti, daqiqa</Label>
            <Input
              type="number"
              min={1}
              value={readString(triggerConfig, "afterMinutes")}
              onChange={(event) => setTriggerConfig("afterMinutes", Number.parseInt(event.target.value || "15", 10))}
            />
          </div>
        ) : null}

        {draft.triggerType === "task_status_changed" ? (
          <>
            <div className="space-y-2">
              <Label>Vazifa holati</Label>
              <Select
                value={readString(triggerConfig, "status") || "completed"}
                onValueChange={(value) => setTriggerConfig("status", value)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="completed">Yakunlandi</SelectItem>
                  <SelectItem value="reopened">Qayta ochildi</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Vazifa nomida bo‘lishi kerak</Label>
              <Input
                value={readString(triggerConfig, "titleContains")}
                onChange={(event) => setTriggerConfig("titleContains", event.target.value)}
                placeholder="Ixtiyoriy"
              />
            </div>
            <div className="flex items-center gap-2 pt-7">
              <Switch
                checked={readBoolean(triggerConfig, "onlyAutomationTasks", false)}
                onCheckedChange={(checked) => setTriggerConfig("onlyAutomationTasks", checked)}
              />
              <span className="text-sm text-neutral-500 dark:text-neutral-400">Faqat robot yaratgan vazifalar</span>
            </div>
          </>
        ) : null}

        <DocumentTriggerFields
          triggerType={draft.triggerType}
          triggerConfig={triggerConfig}
          setTriggerConfig={setTriggerConfig}
        />
        <PaymentTriggerFields
          triggerType={draft.triggerType}
          triggerConfig={triggerConfig}
          setTriggerConfig={setTriggerConfig}
        />
        <DeliveryTriggerFields
          triggerType={draft.triggerType}
          triggerConfig={triggerConfig}
          setTriggerConfig={setTriggerConfig}
        />
        <CrmRobotTriggerFields
          triggerType={draft.triggerType}
          triggerConfig={triggerConfig}
          setTriggerConfig={setTriggerConfig}
        />
        <AdvancedRobotTriggerFields
          triggerType={draft.triggerType}
          triggerConfig={triggerConfig}
          setTriggerConfig={setTriggerConfig}
        />
      </div>

      <div className="mt-4 flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onCancel}>
          Bekor qilish
        </Button>
        <Button type="button" onClick={onSave} disabled={saving || draft.name.trim().length === 0}>
          {saving ? "Saqlanmoqda..." : "Saqlash"}
        </Button>
      </div>
    </div>
  )
}
