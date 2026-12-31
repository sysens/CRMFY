import type { AutomationCatalogItem } from "./types"

/** Sozlamalardagi qoidalar amallari. Bir qismi robotlar katalogida yo'q, lekin qoida robotlar oynasida ham ko'rinadi */
export const ACTION_TYPES = [
  { value: 'create_task', label: 'Vazifa yaratish' },
  { value: 'add_tag', label: 'Teg qo\'shish' },
  { value: 'remove_tag', label: 'Tegni olib tashlash' },
  { value: 'assign_user', label: 'Xodimga biriktirish' },
  { value: 'assign_round_robin_online', label: 'Online operatorlarga navbat bilan biriktirish' },
  { value: 'change_field', label: 'Maydonni o\'zgartirish' },
  { value: 'complete_deal_tasks', label: 'Bitimning ochiq vazifalarini yakunlash' },
  { value: 'complete_task', label: 'Vazifani yakunlash' },
  { value: 'send_email', label: 'Email yuborish' },
  { value: 'send_webhook', label: 'Webhook yuborish' },
  { value: 'send_sms', label: 'SMS yuborish' },
  { value: 'send_notification', label: 'Bildirishnoma yuborish' },
  { value: 'wait_delay', label: 'Kutish (delay)' },
] as const

/** "Maydonni o'zgartirish" amali o'zgartira oladigan bitim maydonlari */
export const CHANGE_FIELDS = [
  ['ownerId', 'Mas\'ul'],
  ['leadSource', 'Lid manbasi'],
  ['status', 'Holat'],
  ['stageId', 'Bosqich'],
  ['valueCents', 'Narxi'],
] as const

/** Katalogda taklif qilinmaydigan, lekin saqlangan qoidalarda qolgan triggerlar */
export const RETIRED_TRIGGER_LABELS: Record<string, string> = {
  invoice_payment_paid: 'Hisob to\'langanini kuzatish',
  order_payment_paid: 'Buyurtma to\'langanini kuzatish',
  payment_link_paid: 'To\'lov havolasi to\'langanini kuzatish',
}

export function getActionTitle(actionType: string, catalogItems: AutomationCatalogItem[]): string {
  return (
    catalogItems.find((item) => item.actionType === actionType)?.title ??
    ACTION_TYPES.find((item) => item.value === actionType)?.label ??
    actionType
  )
}
