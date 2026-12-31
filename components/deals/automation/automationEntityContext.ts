import type { ActionType, TriggerType } from "@/lib/types/automation"
import type { AutomationCatalogItem } from "./types"

/** Robotlar qaysi CRM elementi (bitim yoki lid) boardida sozlanmoqda */
export type AutomationEntityType = "deal" | "lead"

/**
 * Lid robotlari uchun ruxsat etilgan amallar.
 * Server ro'yxatining nusxasi: lib/server/automations/lead-runner.ts → LEAD_SUPPORTED_ACTION_TYPES
 * (server boshqa amallarni lid robotlari uchun 400 bilan rad etadi).
 */
export const LEAD_SAFE_ACTION_TYPES: ReadonlySet<ActionType> = new Set<ActionType>([
  "send_notification",
  "create_task",
  "schedule_activity",
  "assign_user",
  "assign_round_robin_online",
  "add_timeline_comment",
  "send_webhook",
  "send_sms",
])

/**
 * Lid runner bajaradigan triggerlar (lib/server/automations/lead-runner.ts):
 * stage_entry / lead_status_changed (lid statusi o'zgarganda) va lead_created.
 */
export const LEAD_SUPPORTED_TRIGGER_TYPES: ReadonlySet<TriggerType> = new Set<TriggerType>([
  "stage_entry",
  "lead_status_changed",
  "lead_created",
])

/** Katalog elementi tanlangan kontekstda ishlaydimi */
export function isCatalogItemAvailable(item: AutomationCatalogItem, entityType: AutomationEntityType): boolean {
  if (entityType !== "lead") return true
  return (
    item.kind === "rule" &&
    Boolean(item.actionType && LEAD_SAFE_ACTION_TYPES.has(item.actionType)) &&
    LEAD_SUPPORTED_TRIGGER_TYPES.has(item.triggerType)
  )
}

/** Katalog matnlari bitim uchun yozilgan: lid doskasida nomi, izohi va tayyor xabar matni "lid" deb chiqadi */
export function toEntityCatalogItem(item: AutomationCatalogItem, entityType: AutomationEntityType): AutomationCatalogItem {
  if (entityType !== "lead") return item
  return JSON.parse(JSON.stringify(item).replaceAll("Bitim", "Lid").replaceAll("bitim", "lid")) as AutomationCatalogItem
}

export interface AutomationTemplateToken {
  token: string
  label: string
}

const CONTACT_AND_OWNER_TOKENS: readonly AutomationTemplateToken[] = [
  { token: "{{contact.name}}", label: "Mijoz ismi" },
  { token: "{{contact.phone}}", label: "Mijoz telefoni" },
  { token: "{{contact.email}}", label: "Mijoz emaili" },
  { token: "{{owner.name}}", label: "Mas'ul xodim" },
]

/** Bitim robotlari: lib/server/automations/templates.ts (deal.* + contact.* + owner.*) */
const DEAL_TEMPLATE_TOKENS: readonly AutomationTemplateToken[] = [
  ...CONTACT_AND_OWNER_TOKENS,
  { token: "{{deal.title}}", label: "Bitim nomi" },
  { token: "{{deal.value}}", label: "Bitim summasi" },
  { token: "{{deal.currency}}", label: "Bitim valyutasi" },
  { token: "{{deal.stage}}", label: "Bitim bosqichi" },
  { token: "{{deal.id}}", label: "Bitim ID" },
]

/** Lid robotlari: lid runner lead.* + contact.* + owner.* qiymatlarini to'ldiradi (deal.* bo'sh bo'ladi) */
const LEAD_TEMPLATE_TOKENS: readonly AutomationTemplateToken[] = [
  { token: "{{lead.name}}", label: "Lid ismi" },
  { token: "{{lead.phone}}", label: "Lid telefoni" },
  { token: "{{lead.email}}", label: "Lid emaili" },
  { token: "{{lead.status}}", label: "Lid holati" },
  ...CONTACT_AND_OWNER_TOKENS,
]

/** Oldingi robotlar shu bitim uchun saqlagan natijalar (template-vars.ts); lid robotlarida bunday qiymat yo'q */
export const DEAL_STORED_TOKENS: readonly AutomationTemplateToken[] = [
  { token: "{{var.mathResult}}", label: "Hisob-kitob roboti natijasi" },
  { token: "{{var.generatedCode}}", label: "«Tasodifiy kod» roboti yaratgan kod" },
  { token: "{{var.<nomi>}}", label: "O'zgaruvchi robotida siz bergan nom" },
  { token: "{{runtime.paymentLink}}", label: "«To'lov havolasi» roboti yaratgan havola" },
  { token: "{{runtime.<maydon>}}", label: "«Ma'lumot olish» roboti o'qigan maydon, masalan {{runtime.phone}}" },
]

export function getAutomationTemplateTokens(entityType: AutomationEntityType): readonly AutomationTemplateToken[] {
  return entityType === "lead" ? LEAD_TEMPLATE_TOKENS : DEAL_TEMPLATE_TOKENS
}

/**
 * Amal turi uchun tokenlar qo'shiladigan asosiy matn maydoni (actionConfigJson kaliti).
 * Faqat server shablonni render qiladigan maydonlar.
 */
const PRIMARY_TEMPLATE_FIELD: Partial<Record<ActionType, { key: string; label: string }>> = {
  send_notification: { key: "message", label: "Xabar" },
  send_telegram_to_employee: { key: "message", label: "Xabar" },
  send_sms: { key: "body", label: "SMS matni" },
  add_timeline_comment: { key: "comment", label: "Izoh" },
  create_task: { key: "description", label: "Vazifa tavsifi" },
  schedule_activity: { key: "description", label: "Faoliyat tavsifi" },
  send_email: { key: "body", label: "Email matni" },
  send_message: { key: "body", label: "Xabar matni" },
  send_whatsapp_message: { key: "body", label: "WhatsApp xabar matni" },
}

export function getPrimaryTemplateField(
  actionType: ActionType | null | undefined
): { key: string; label: string } | null {
  return actionType ? PRIMARY_TEMPLATE_FIELD[actionType] ?? null : null
}

/** Tokenni mavjud matn oxiriga qo'shadi (kerak bo'lsa bo'sh joy bilan) */
export function appendTemplateToken(currentValue: string, token: string): string {
  if (!currentValue) return token
  return /\s$/.test(currentValue) ? `${currentValue}${token}` : `${currentValue} ${token}`
}
