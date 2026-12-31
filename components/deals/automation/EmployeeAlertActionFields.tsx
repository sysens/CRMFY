"use client"

import type { ActionType } from "@/lib/types/automation"

import { SelectField, TextAreaField, TextField, readString, type SetConfig } from "./advancedAutomationFieldUtils"
import { EmployeeAlertRecipientFields } from "./EmployeeAlertRecipientFields"
import type { AutomationConfigRecord } from "./types"

const EMPLOYEE_ALERT_ACTIONS = new Set<ActionType>([
  "send_notification",
  "create_feed_post",
  "create_internal_chat",
  "add_internal_chat_members",
  "send_internal_chat_message",
  "send_direct_employee_message",
  "send_employee_email",
  "send_employee_sms",
  "send_telegram_to_employee",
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
  | "send_telegram_to_employee"

type Props = {
  actionType: EmployeeAlertActionType
  config: AutomationConfigRecord
  setActionConfig: SetConfig
}

export function isEmployeeAlertAction(actionType: ActionType | undefined): actionType is EmployeeAlertActionType {
  return Boolean(actionType && EMPLOYEE_ALERT_ACTIONS.has(actionType))
}

export function EmployeeAlertActionFields({ actionType, config, setActionConfig }: Props) {
  return (
    <>
      {actionType !== "send_internal_chat_message" ? (
        <EmployeeAlertRecipientFields config={config} setActionConfig={setActionConfig} />
      ) : null}

      {actionType === "send_notification" || actionType === "send_telegram_to_employee" ? (
        <>
          <TextField label="Sarlavha" field="title" config={config} setConfig={setActionConfig} />
          <TextField label="Xabar" field="message" config={config} setConfig={setActionConfig} />
        </>
      ) : null}

      {actionType === "create_feed_post" ? (
        <>
          <TextField label="Yangilik sarlavhasi" field="title" config={config} setConfig={setActionConfig} />
          <SelectField
            label="Muhimlik"
            field="importance"
            fallback="notification"
            config={config}
            setConfig={setActionConfig}
            options={[["announcement", "E’lon"], ["notification", "Bildirishnoma"], ["message", "Xabar"]]}
          />
          <TextAreaField label="Yangilik matni" field="body" config={config} setConfig={setActionConfig} />
        </>
      ) : null}

      {actionType === "create_internal_chat" ? (
        <>
          <TextField label="Chat nomi" field="title" config={config} setConfig={setActionConfig} />
          <TextAreaField label="Birinchi xabar" field="initialMessage" config={config} setConfig={setActionConfig} />
        </>
      ) : null}

      {actionType === "add_internal_chat_members" || actionType === "send_internal_chat_message" ? (
        <>
          <SelectField
            label="Chat tanlash"
            field="chatReference"
            config={config}
            setConfig={setActionConfig}
            options={[["latest_for_deal", "Bitimdagi oxirgi guruh chat"], ["by_id", "Chat ID orqali"]]}
          />
          {config.chatReference === "by_id" ? (
            <TextField label="Chat ID" field="chatId" config={config} setConfig={setActionConfig} />
          ) : null}
        </>
      ) : null}

      {actionType === "send_internal_chat_message" || actionType === "send_direct_employee_message" ? (
        <TextAreaField label="Ichki xabar" field="body" config={config} setConfig={setActionConfig} />
      ) : null}

      {actionType === "send_employee_email" ? (
        <>
          <TextField label="Email mavzusi" field="subject" config={config} setConfig={setActionConfig} />
          <TextAreaField label="Email matni" field="body" config={config} setConfig={setActionConfig} />
        </>
      ) : null}

      {actionType === "send_employee_sms" ? (
        <TextAreaField
          label={`SMS matni (${readString(config, "body").length}/200)`}
          field="body"
          maxLength={200}
          config={config}
          setConfig={setActionConfig}
        />
      ) : null}
    </>
  )
}
