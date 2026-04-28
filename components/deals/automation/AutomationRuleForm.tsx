"use client"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import type { AutomationConfigRecord, AutomationDraft, AutomationStage } from "./types"

interface AutomationRuleFormProps {
  draft: AutomationDraft
  stage: AutomationStage
  saving: boolean
  onDraftChange: (draft: AutomationDraft) => void
  onCancel: () => void
  onSave: () => void
}

function readString(config: AutomationConfigRecord, key: string): string {
  const value = config[key]
  return typeof value === "string" || typeof value === "number" ? String(value) : ""
}

function readBoolean(config: AutomationConfigRecord, key: string, fallback = false): boolean {
  const value = config[key]
  return typeof value === "boolean" ? value : fallback
}

function updateConfig(config: AutomationConfigRecord, key: string, value: string | number | boolean | null): AutomationConfigRecord {
  return { ...config, [key]: value }
}

export function AutomationRuleForm({
  draft,
  onCancel,
  onDraftChange,
  onSave,
  saving,
  stage,
}: AutomationRuleFormProps) {
  const config = draft.actionConfigJson
  const setActionConfig = (key: string, value: string | number | boolean | null) => {
    onDraftChange({ ...draft, actionConfigJson: updateConfig(config, key, value) })
  }

  return (
    <div className="border-t border-border bg-background p-4">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-foreground">{stage.name} bosqichi uchun sozlash</p>
          <p className="text-xs text-muted-foreground">
            Test rejimida SMS, email, webhook yoki kanal xabari real yuborilmaydi.
          </p>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">Faol</span>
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

        {draft.actionType === "send_notification" ? (
          <>
            <div className="space-y-2">
              <Label>Sarlavha</Label>
              <Input value={readString(config, "title")} onChange={(event) => setActionConfig("title", event.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Xabar</Label>
              <Input value={readString(config, "message")} onChange={(event) => setActionConfig("message", event.target.value)} />
            </div>
          </>
        ) : null}

        {draft.actionType === "send_sms" ? (
          <>
            <div className="space-y-2">
              <Label>Telefon</Label>
              <Input value={readString(config, "phone")} onChange={(event) => setActionConfig("phone", event.target.value)} />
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

        {draft.actionType === "create_task" ? (
          <>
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
              <span className="text-sm text-muted-foreground">Faqat liniyadagi xodimlar</span>
            </div>
          </>
        ) : null}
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
