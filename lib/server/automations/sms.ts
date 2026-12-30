import { getWorkspacePhoneCountry, normalizePhone } from "@/lib/server/contacts"
import { decryptSecret } from "@/lib/server/crypto"
import { sendHttpsmsMessage } from "@/lib/server/httpsms-client"

import { getActiveHttpsmsAccount } from "./employee-alerts"

export type AutomationSmsResult =
  | { success: true; to: string; messageId: string | null }
  | { success: false; to: string | null; error: string }

/**
 * Mijozga SMS yuborish — workspace'ning o'z httpSMS akkaunti orqali
 * (platforma env kalitlari ishlatilmaydi).
 */
export async function sendAutomationSms(input: {
  workspaceId: string
  to: string | null | undefined
  body: string
  requestId: string
}): Promise<AutomationSmsResult> {
  const to = normalizePhone(input.to, await getWorkspacePhoneCountry(input.workspaceId))
  if (!to) {
    return { success: false, to: null, error: "sms_recipient_phone_missing" }
  }
  if (!input.body.trim()) {
    return { success: false, to, error: "sms_body_empty" }
  }

  const account = await getActiveHttpsmsAccount(input.workspaceId)
  if (!account) {
    return { success: false, to, error: "sms_provider_not_configured" }
  }

  const apiKey = decryptSecret(account.accessTokenEncrypted)
  const from = account.externalId || account.credentials?.phoneNumber
  if (!apiKey || !from) {
    return { success: false, to, error: "sms_provider_invalid" }
  }

  try {
    const response = await sendHttpsmsMessage({
      apiKey,
      from,
      to,
      content: input.body,
      requestId: input.requestId,
    })
    return { success: true, to, messageId: response.id ?? null }
  } catch (error) {
    return { success: false, to, error: error instanceof Error ? error.message : "sms_send_failed" }
  }
}

/** Timeline/audit uchun telefonni qisman yashiradi: +99890*****67 */
export function maskPhone(phone: string | null): string | null {
  if (!phone) return null
  if (phone.length <= 6) return phone
  return `${phone.slice(0, 6)}${"*".repeat(Math.max(0, phone.length - 8))}${phone.slice(-2)}`
}
