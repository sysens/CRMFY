"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import {
  BooleanSwitch,
  CommaListInput,
  NumberField,
  SelectField,
  TextAreaField,
  TextField,
  parseNumberInput,
  readString,
  readStringArray,
} from "./advancedAutomationFieldUtils"
import { DeliveryActionFields, DeliveryTriggerFields, isDeliveryAction } from "./DeliveryAutomationFields"
import { DocumentActionFields, DocumentTriggerFields, isDocumentAction } from "./DocumentAutomationFields"
import { EmployeeAlertActionFields, isEmployeeAlertAction } from "./EmployeeAlertActionFields"
import { PaymentActionFields, PaymentTriggerFields, isPaymentAction } from "./PaymentAutomationFields"
import { CrmRobotActionFields, CrmRobotTriggerFields, isCrmRobotAction } from "./CrmRobotAutomationFields"
import { AdvancedRobotActionFields, AdvancedRobotTriggerFields, isAdvancedRobotAction } from "./AdvancedRobotAutomationFields"
import { SettingsActionFields } from "./SettingsActionFields"
import { StageField } from "./automationPickers"
import {
  appendTemplateToken,
  getAutomationTemplateTokens,
  getPrimaryTemplateField,
  type AutomationEntityType,
} from "./automationEntityContext"
import type { AutomationConfigValue, AutomationDraft, AutomationStage } from "./types"

interface AutomationRuleFormProps {
  draft: AutomationDraft
  stage: AutomationStage
  saving: boolean
  /** Funksiya qabul qiladi: bitta hodisada ikki maydon o'zgarsa, birinchisi yo'qolmasin */
  onDraftChange: (update: (current: AutomationDraft) => AutomationDraft) => void
  onCancel: () => void
  onSave: () => void
  /** Qaysi CRM elementi uchun robot: shablon tokenlari ro'yxati shunga bog'liq */
  entityType?: AutomationEntityType
  /** Forma faqat birinchi amalni ko'rsatadi: Sozlamalarda yaratilgan qoidada ular ko'proq bo'lishi mumkin */
  hiddenActionCount?: number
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
      <p className="text-sm font-medium leading-none">Shablon tokenlari</p>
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

const TASK_TYPES: Array<[string, string]> = [
  ["call", "Qo‘ng‘iroq"],
  ["meet", "Uchrashuv"],
  ["message", "Xabar"],
  ["email", "Email"],
]

const DELAY_UNITS = [
  { minutes: 1440, label: "Kun" },
  { minutes: 60, label: "Soat" },
  { minutes: 1, label: "Daqiqa" },
]

/** Muddat daqiqada saqlanadi, lekin kun yoki soatda kiritilishi mumkin */
function DelayField({ minutes, onChange }: { minutes: string; onChange: (minutes: number | "") => void }) {
  const [unit, setUnit] = useState(
    () => DELAY_UNITS.find((item) => Number(minutes) > 0 && Number(minutes) % item.minutes === 0)?.minutes ?? 1
  )
  const [amount, setAmount] = useState(() => (minutes ? String(Number(minutes) / unit) : ""))

  const update = (nextAmount: string, nextUnit: number) => {
    setAmount(nextAmount)
    setUnit(nextUnit)
    onChange(nextAmount === "" ? "" : Math.round(Number(nextAmount) * nextUnit))
  }

  return (
    <div className="space-y-2">
      <Label htmlFor="automation-delay">Bosqichga o‘tgandan keyin kutish vaqti</Label>
      <div className="flex gap-2">
        <Input
          id="automation-delay"
          type="number"
          min={1}
          value={amount}
          onChange={(event) => update(event.target.value, unit)}
        />
        <Select value={String(unit)} onValueChange={(value) => update(amount, Number(value))}>
          <SelectTrigger className="w-32 shrink-0" aria-label="Vaqt birligi">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {DELAY_UNITS.map((item) => (
              <SelectItem key={item.minutes} value={String(item.minutes)}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  )
}

export function AutomationRuleForm({
  draft,
  entityType = "deal",
  hiddenActionCount = 0,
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
    onDraftChange((current) => ({ ...current, actionConfigJson: { ...current.actionConfigJson, [key]: value } }))
  }
  const setTriggerConfig = (key: string, value: AutomationConfigValue) => {
    onDraftChange((current) => ({ ...current, triggerConfigJson: { ...current.triggerConfigJson, [key]: value } }))
  }

  return (
    <div className="bg-neutral-50 p-5 dark:bg-neutral-950">
      {/* pr-10: dialogning yopish tugmasi "Faol" ustiga tushmasin */}
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3 pr-10">
        <div>
          <p className="text-sm font-semibold text-neutral-950 dark:text-neutral-50">{stage.name} bosqichi uchun sozlash</p>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Test rejimida SMS, email, webhook yoki kanal xabari real yuborilmaydi.
          </p>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <span className="text-neutral-500 dark:text-neutral-400">Faol</span>
          <Switch
            aria-label="Faol"
            checked={draft.enabled}
            onCheckedChange={(enabled) => onDraftChange((current) => ({ ...current, enabled }))}
          />
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="automation-name">Nomi</Label>
          <Input
            id="automation-name"
            maxLength={120}
            value={draft.name}
            onChange={(event) => {
              const name = event.target.value
              onDraftChange((current) => ({ ...current, name }))
            }}
          />
        </div>
        <div className="space-y-2">
          <p className="text-sm font-medium leading-none">Turi</p>
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            {draft.kind === "trigger"
              ? `Trigger — shart bajarilsa, ${entityType === "lead" ? "lidni" : "bitimni"} «${stage.name}» bosqichiga o‘tkazadi`
              : "Robot — shart bajarilsa, quyidagi amalni bajaradi"}
          </p>
          {hiddenActionCount > 0 ? (
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              Bu qoidada bu yerda ko‘rinmaydigan yana {hiddenActionCount} ta amal bor. Ular saqlanib qoladi va
              Sozlamalarda o‘zgartiriladi.
            </p>
          ) : null}
        </div>

        {draft.triggerType === "time_based" ? (
          <DelayField
            minutes={readString(triggerConfig, "afterMinutes")}
            onChange={(minutes) => setTriggerConfig("afterMinutes", minutes)}
          />
        ) : null}

        {isEmployeeAlertAction(draft.actionType) ? (
          <EmployeeAlertActionFields actionType={draft.actionType} config={config} setActionConfig={setActionConfig} />
        ) : null}

        {isDocumentAction(draft.actionType) ? (
          <DocumentActionFields actionType={draft.actionType} config={config} setActionConfig={setActionConfig} />
        ) : null}

        {draft.actionType === "validate_application_documents" ? (
          <>
            <div className="space-y-2">
              <StageField
                label="Hujjatlar to‘liq bo‘lsa, o‘tkaziladigan bosqich"
                noneLabel="Tanlanmagan"
                field="targetStageId"
                config={config}
                setConfig={setActionConfig}
              />
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Tanlanmasa, bitim joyida qoladi: robot faqat hujjatlarni tekshiradi.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="minimumDocumentCount">Kamida nechta imzolangan hujjat kerak</Label>
              <Input
                id="minimumDocumentCount"
                type="number"
                min={0}
                value={readString(config, "minimumDocumentCount")}
                onChange={(event) => setActionConfig("minimumDocumentCount", parseNumberInput(event.target.value))}
                placeholder="3"
              />
            </div>
            <BooleanSwitch
              label="Depozit to‘lovi shart"
              field="requireDepositPayment"
              fallback
              config={config}
              setConfig={setActionConfig}
            />
          </>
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

        <SettingsActionFields actionType={draft.actionType} config={config} setActionConfig={setActionConfig} />

        {draft.actionType === "send_sms" ? (
          <>
            <div className="space-y-2">
              <TextField label="Telefon (ixtiyoriy)" field="phone" config={config} setConfig={setActionConfig} placeholder="Bo‘sh qoldirilsa — mijoz telefoni" />
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Bo‘sh qoldirilsa SMS mijoz telefoniga yuboriladi. Boshqa raqam yoki {"{{contact.phone}}"} kabi token kiritish mumkin.
              </p>
            </div>
            <TextAreaField label="SMS matni" field="body" config={config} setConfig={setActionConfig} />
          </>
        ) : null}

        {draft.actionType === "send_email" ? (
          <>
            <TextField label="Email (ixtiyoriy)" field="to" config={config} setConfig={setActionConfig} placeholder="Bo‘sh qoldirilsa — mijoz emaili" />
            <TextField label="Mavzu" field="subject" config={config} setConfig={setActionConfig} />
            <TextAreaField label="Email matni" field="body" config={config} setConfig={setActionConfig} />
          </>
        ) : null}

        {draft.actionType === "send_webhook" ? (
          <div className="md:col-span-2">
            <TextField label="Webhook URL" field="url" config={config} setConfig={setActionConfig} />
          </div>
        ) : null}

        {draft.actionType === "send_message" ? (
          <TextAreaField label="Xabar matni" field="body" config={config} setConfig={setActionConfig} />
        ) : null}

        {draft.actionType === "add_timeline_comment" ? (
          <TextAreaField label="Izoh" field="comment" config={config} setConfig={setActionConfig} />
        ) : null}

        {draft.actionType === "send_whatsapp_message" ? (
          <TextAreaField label="WhatsApp xabar matni" field="body" config={config} setConfig={setActionConfig} />
        ) : null}

        {draft.actionType === "make_call" ? (
          <>
            <TextField label="Telefon" field="phone" config={config} setConfig={setActionConfig} placeholder="Ixtiyoriy" />
            <NumberField label="Necha daqiqadan keyin" field="dueInMinutes" min={0} config={config} setConfig={setActionConfig} />
            <TextAreaField label="Qo‘ng‘iroq skripti" field="script" config={config} setConfig={setActionConfig} />
          </>
        ) : null}

        {draft.actionType === "create_task" ? (
          <>
            <TextField label="Vazifa nomi" field="title" config={config} setConfig={setActionConfig} placeholder="Masalan: Mijoz bilan bog‘lanish" />
            <SelectField label="Vazifa turi" field="type" config={config} setConfig={setActionConfig} options={TASK_TYPES} />
            <NumberField label="Necha daqiqadan keyin" field="dueInMinutes" min={0} config={config} setConfig={setActionConfig} />
            <NumberField label="Eslatma, muddatdan necha daqiqa oldin" field="reminderInMinutes" min={0} config={config} setConfig={setActionConfig} />
            <TextAreaField label="Vazifa tavsifi" field="description" config={config} setConfig={setActionConfig} />
          </>
        ) : null}

        {draft.actionType === "complete_deal_tasks" ? (
          <>
            <SelectField
              label="Vazifa turi"
              field="taskType"
              config={config}
              setConfig={(key, value) => setActionConfig(key, value === "__all__" ? null : value)}
              options={[["__all__", "Barcha turlar"], ...TASK_TYPES]}
            />
            <BooleanSwitch label="Faqat robot yaratgan vazifalar" field="onlyAutomationTasks" fallback className="pt-7" config={config} setConfig={setActionConfig} />
          </>
        ) : null}

        {draft.actionType === "schedule_activity" ? (
          <>
            <TextField label="Faoliyat nomi" field="title" config={config} setConfig={setActionConfig} />
            <SelectField label="Faoliyat turi" field="type" fallback="meet" config={config} setConfig={setActionConfig} options={TASK_TYPES} />
            <NumberField label="Necha daqiqadan keyin" field="dueInMinutes" min={0} config={config} setConfig={setActionConfig} />
            <NumberField label="Eslatma, muddatdan necha daqiqa oldin" field="reminderInMinutes" min={0} config={config} setConfig={setActionConfig} />
            <TextAreaField label="Faoliyat tavsifi" field="description" config={config} setConfig={setActionConfig} />
          </>
        ) : null}

        {draft.actionType === "wait_delay" ? (
          <NumberField label="Kutish vaqti, daqiqa" field="delayMinutes" min={1} config={config} setConfig={setActionConfig} />
        ) : null}

        {draft.actionType === "assign_round_robin_online" ? (
          <>
            <TextField label="Rol nomi" field="roleName" config={config} setConfig={setActionConfig} placeholder="Operator" />
            <BooleanSwitch label="Faqat liniyadagi xodimlar" field="requireOnline" fallback className="pt-7" config={config} setConfig={setActionConfig} />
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
              <Label htmlFor="automation-keywords">Kalit so‘zlar</Label>
              <CommaListInput
                id="automation-keywords"
                value={readStringArray(triggerConfig, "keywords")}
                onChange={(keywords) => setTriggerConfig("keywords", keywords)}
                placeholder="narx, kontrakt, to‘lov"
              />
            </div>
            <SelectField
              label="Moslash tartibi"
              field="matchMode"
              config={triggerConfig}
              setConfig={setTriggerConfig}
              options={[["any", "Kamida bittasi"], ["all", "Hammasi"]]}
            />
            <BooleanSwitch label="Katta-kichik harfni ajratish" field="caseSensitive" className="pt-7" config={triggerConfig} setConfig={setTriggerConfig} />
          </>
        ) : null}

        {draft.triggerType === "chat_accept_timeout" ? (
          <NumberField label="Javob kutish vaqti, daqiqa" field="afterMinutes" min={1} config={triggerConfig} setConfig={setTriggerConfig} placeholder="15" />
        ) : null}

        {draft.triggerType === "task_status_changed" ? (
          <>
            <SelectField
              label="Vazifa holati"
              field="status"
              config={triggerConfig}
              setConfig={setTriggerConfig}
              options={[["completed", "Yakunlandi"], ["reopened", "Qayta ochildi"]]}
            />
            <TextField label="Vazifa nomida bo‘lishi kerak" field="titleContains" config={triggerConfig} setConfig={setTriggerConfig} placeholder="Ixtiyoriy" />
            <BooleanSwitch label="Faqat robot yaratgan vazifalar" field="onlyAutomationTasks" className="pt-7" config={triggerConfig} setConfig={setTriggerConfig} />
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
        <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>
          Bekor qilish
        </Button>
        <Button type="button" onClick={onSave} disabled={saving || draft.name.trim().length === 0}>
          {saving ? "Saqlanmoqda..." : "Saqlash"}
        </Button>
      </div>
    </div>
  )
}
