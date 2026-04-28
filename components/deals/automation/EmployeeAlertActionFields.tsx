"use client"

import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import type { ActionType } from "@/lib/types/automation"

import { EmployeeAlertRecipientFields } from "./EmployeeAlertRecipientFields"
import type { AutomationConfigRecord, AutomationConfigValue } from "./types"

const EMPLOYEE_ALERT_ACTIONS = new Set<ActionType>([
  "send_notification",
  "create_feed_post",
  "create_internal_chat",
  "add_internal_chat_members",
  "send_internal_chat_message",
  "send_direct_employee_message",
  "send_employee_email",
  "send_employee_sms",
])

type EmployeeAlertActionType =
  | "send_notification"
  | "create_feed_post"
  | "create_internal_chat"
  | "add_internal_chat_members"
  | "send_internal_chat_message"
  | "send_direct_employee_message"
  | "send_employee_email"
  | "send_employee_sms"

type Props = {
  actionType: EmployeeAlertActionType
  config: AutomationConfigRecord
  setActionConfig: (key: string, value: AutomationConfigValue) => void
}

function readString(config: AutomationConfigRecord, key: string): string {
  const value = config[key]
  return typeof value === "string" || typeof value === "number" ? String(value) : ""
}

export function isEmployeeAlertAction(actionType: ActionType | undefined): actionType is EmployeeAlertActionType {
  return Boolean(actionType && EMPLOYEE_ALERT_ACTIONS.has(actionType))
}

export function EmployeeAlertActionFields({ actionType, config, setActionConfig }: Props) {
  const chatReference = readString(config, "chatReference") || "latest_for_deal"

  return (
    <>
      {actionType !== "send_internal_chat_message" ? (
        <EmployeeAlertRecipientFields config={config} setActionConfig={setActionConfig} />
      ) : null}

      {actionType === "send_notification" ? (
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

      {actionType === "create_feed_post" ? (
        <>
          <div className="space-y-2">
            <Label>Post sarlavhasi</Label>
            <Input value={readString(config, "title")} onChange={(event) => setActionConfig("title", event.target.value)} />
          </div>
          <ImportanceSelect value={readString(config, "importance") || "notification"} onChange={(value) => setActionConfig("importance", value)} />
          <div className="space-y-2 md:col-span-2">
            <Label>Post matni</Label>
            <Textarea value={readString(config, "body")} onChange={(event) => setActionConfig("body", event.target.value)} />
          </div>
        </>
      ) : null}

      {actionType === "create_internal_chat" ? (
        <>
          <div className="space-y-2">
            <Label>Chat nomi</Label>
            <Input value={readString(config, "title")} onChange={(event) => setActionConfig("title", event.target.value)} />
          </div>
          <div className="space-y-2 md:col-span-2">
            <Label>Birinchi xabar</Label>
            <Textarea value={readString(config, "initialMessage")} onChange={(event) => setActionConfig("initialMessage", event.target.value)} />
          </div>
        </>
      ) : null}

      {actionType === "add_internal_chat_members" || actionType === "send_internal_chat_message" ? (
        <>
          <div className="space-y-2">
            <Label>Chat tanlash</Label>
            <Select value={chatReference} onValueChange={(value) => setActionConfig("chatReference", value)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="latest_for_deal">Bitimdagi oxirgi guruh chat</SelectItem>
                <SelectItem value="by_id">Chat ID orqali</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {chatReference === "by_id" ? (
            <div className="space-y-2">
              <Label>Chat ID</Label>
              <Input value={readString(config, "chatId")} onChange={(event) => setActionConfig("chatId", event.target.value)} />
            </div>
          ) : null}
        </>
      ) : null}

      {actionType === "send_internal_chat_message" || actionType === "send_direct_employee_message" ? (
        <div className="space-y-2 md:col-span-2">
          <Label>Ichki xabar</Label>
          <Textarea value={readString(config, "body")} onChange={(event) => setActionConfig("body", event.target.value)} />
        </div>
      ) : null}

      {actionType === "send_employee_email" ? (
        <>
          <div className="space-y-2">
            <Label>Email mavzusi</Label>
            <Input value={readString(config, "subject")} onChange={(event) => setActionConfig("subject", event.target.value)} />
          </div>
          <div className="space-y-2 md:col-span-2">
            <Label>Email matni</Label>
            <Textarea value={readString(config, "body")} onChange={(event) => setActionConfig("body", event.target.value)} />
          </div>
        </>
      ) : null}

      {actionType === "send_employee_sms" ? (
        <div className="space-y-2 md:col-span-2">
          <Label>SMS matni ({readString(config, "body").length}/200)</Label>
          <Textarea
            value={readString(config, "body")}
            maxLength={200}
            onChange={(event) => setActionConfig("body", event.target.value)}
          />
        </div>
      ) : null}
    </>
  )
}

function ImportanceSelect({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="space-y-2">
      <Label>Muhimlik</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="announcement">E’lon</SelectItem>
          <SelectItem value="notification">Bildirishnoma</SelectItem>
          <SelectItem value="message">Xabar</SelectItem>
        </SelectContent>
      </Select>
    </div>
  )
}
