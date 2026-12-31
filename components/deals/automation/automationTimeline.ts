import { DEAL_STATUS_LABELS, LEAD_STATUS_LABELS, TASK_TYPE_LABELS } from "@/lib/constants"
import { UZ_NUMBER_LOCALE } from "@/lib/currency"
import { formatUzDate } from "@/lib/shared/uz-date"

/** Robotlar tarixga yozadigan "automation.*" hodisalarining foydalanuvchiga ko'rinadigan matni. */
const EVENT_LABELS: Record<string, string> = {
  activity_scheduled: "Robot vazifa rejalashtirdi",
  ad_event_sent: "Robot reklama tizimiga hodisa yubordi",
  ad_event_skipped: "Robot reklama tizimiga hodisa yubormadi",
  auto_payment_failed: "Avtomatik to'lov amalga oshmadi",
  call_skipped: "Robot qo'ng'iroq qilmadi",
  call_started: "Robot qo'ng'iroqni boshladi",
  call_task_created: "Robot qo'ng'iroq vazifasini yaratdi",
  code_generated: "Robot kod yaratdi",
  comment_added: "Robot izoh qoldirdi",
  company_details_updated: "Robot kompaniya rekvizitlarini yangiladi",
  contact_updated: "Robot kontaktni yangiladi",
  crm_item_created: "Robot CRM elementini yaratdi",
  crm_item_deleted: "Robot CRM elementini o'chirdi",
  crm_item_information_collected: "Robot CRM elementi ma'lumotini oldi",
  crm_item_missing: "CRM elementi topilmadi",
  crm_item_soft_deleted: "Robot elementni savatga ko'chirdi",
  crm_item_updated: "Robot CRM elementini yangiladi",
  customer_exception_added: "Robot mijozni istisnolar ro'yxatiga qo'shdi",
  deal_copied: "Robot bitim nusxasini yaratdi",
  deal_tasks_completed: "Robot bitim vazifalarini yakunladi",
  direct_employee_message_sent: "Robot xodimga xabar yubordi",
  document_created: "Robot hujjat yaratdi",
  document_signature_sent: "Robot hujjatni imzolashga yubordi",
  document_signature_skipped: "Hujjat imzolashga yuborilmadi",
  documents_validated: "Robot hujjatlarni tekshirdi: hammasi joyida",
  documents_validation_failed: "Robot hujjatlarni tekshirdi: kamchilik bor",
  email_failed: "Robot email yubora olmadi",
  email_sent: "Robot email yubordi",
  employee_email_sent: "Robot xodimga email yubordi",
  employee_information_collected: "Robot xodim ma'lumotini oldi",
  employee_sms_sent: "Robot xodimga SMS yubordi",
  entity_details_skipped: "Rekvizitlar yangilanmadi",
  entity_details_updated: "Robot rekvizitlarni yangiladi",
  entity_details_values_extracted: "Robot rekvizitlardan ma'lumot oldi",
  failed: "Robot amali bajarilmadi",
  feed_post_created: "Robot yangiliklar lentasiga yozdi",
  internal_chat_created: "Robot ichki chat yaratdi",
  internal_chat_members_added: "Robot ichki chatga xodim qo'shdi",
  internal_chat_message_sent: "Robot ichki chatga xabar yubordi",
  lead_auto_closed: "Lid avtomatik yopildi",
  lead_distributed: "Lid xodimga taqsimlandi",
  lead_distribution_requeued: "Lid qayta taqsimlashga qo'yildi",
  lead_owner_changed: "Robot lid mas'ulini o'zgartirdi",
  lead_sla_breach: "Lidga javob berish muddati o'tib ketdi",
  list_item_created: "Robot ro'yxatga element qo'shdi",
  list_item_information_collected: "Robot ro'yxat elementi ma'lumotini oldi",
  list_item_missing: "Ro'yxat elementi topilmadi",
  list_item_updated: "Robot ro'yxat elementini yangiladi",
  math_operation_completed: "Robot hisob-kitob qildi",
  message_enqueued: "Robot xabar yubordi",
  message_skipped: "Robot xabar yubormadi",
  observers_changed: "Robot kuzatuvchilarni o'zgartirdi",
  payment_information_extracted: "Robot to'lov ma'lumotini oldi",
  payment_link_created: "Robot to'lov havolasini yaratdi",
  payment_link_reused: "Mavjud to'lov havolasi ishlatildi",
  payment_link_skipped: "To'lov havolasi yaratilmadi",
  payment_resource_created: "Robot to'lov yaratdi",
  product_item_added: "Robot mahsulot qo'shdi",
  product_item_information_extracted: "Robot mahsulot ma'lumotini oldi",
  product_items_copied: "Robot mahsulotlarni nusxaladi",
  product_items_deleted: "Robot mahsulotlarni o'chirdi",
  product_items_skipped: "Mahsulotlar nusxalanmadi",
  qr_code_created: "Robot QR kod yaratdi",
  repeat_lead_created: "Robot takroriy lid yaratdi",
  repeat_lead_skipped: "Takroriy lid yaratilmadi",
  resource_reservation_cancelled: "Robot resurs bronini bekor qildi",
  resource_reserved: "Robot resursni bron qildi",
  responsible_changed: "Robot mas'ul xodimni o'zgartirdi",
  round_robin_assigned: "Robot navbat bo'yicha mas'ul biriktirdi",
  round_robin_skipped: "Navbat bo'yicha mas'ul biriktirilmadi",
  sms_failed: "Robot SMS yubora olmadi",
  sms_sent: "Robot SMS yubordi",
  skipped: "Robot amali o'tkazib yuborildi",
  spa_item_created: "Robot smart-jarayon elementini yaratdi",
  spa_item_deleted: "Robot smart-jarayon elementini o'chirdi",
  spa_item_information_collected: "Robot smart-jarayon elementi ma'lumotini oldi",
  spa_item_missing: "Smart-jarayon elementi topilmadi",
  spa_item_updated: "Robot smart-jarayon elementini yangiladi",
  stage_changed: "Robot bosqichni o'zgartirdi",
  task_information_collected: "Robot vazifa ma'lumotini oldi",
  task_information_missing: "Vazifa topilmadi",
  task_skipped: "Robot vazifa yaratmadi",
  telegram_fallback_sent: "Telegram orqali yetib bormadi: xabar tizim ichida yuborildi",
  telegram_sent: "Robot Telegram xabar yubordi",
  trigger_stage_moved: "Trigger bitimni boshqa bosqichga o'tkazdi",
  variable_changed: "Robot o'zgaruvchini yangiladi",
  wait_delay: "Robot kutmoqda",
  wait_delay_resumed: "Robot kutishdan keyin davom etdi",
  wait_delay_scheduled: "Robot kutishga qo'yildi",
  whatsapp_message_enqueued: "Robot WhatsApp xabar yubordi",
  whatsapp_message_skipped: "Robot WhatsApp xabar yubormadi",
  workflow_changed: "Jarayon ma'lumotni o'zgartirdi",
}

/** Faqat shu kalitlar ko'rsatiladi: qolganlari (ruleId, actionId, via...) texnik ma'lumot. */
const DETAIL_LABELS: Record<string, string> = {
  change: "O'zgarish",
  code: "Kod",
  comment: "Izoh",
  delayMinutes: "Kutish (daqiqa)",
  email: "Email",
  error: "Sabab",
  message: "Xabar",
  name: "Nomi",
  phone: "Telefon",
  preview: "Matn",
  productName: "Mahsulot",
  publicUrl: "Havola",
  reason: "Sabab",
  result: "Natija",
  subject: "Mavzu",
  title: "Sarlavha",
  value: "Qiymat",
  workflowName: "Jarayon",
}

const REASON_LABELS: Record<string, string> = {
  "No recipient email provided": "mijozning email manzili kiritilmagan",
  "Workspace email integration is invalid": "email ulanishi sozlamasi noto'g'ri",
  "Workspace email integration is not configured": "email ulanmagan",
  ad_provider_not_configured: "reklama tizimi ulanmagan",
  contact_phone_invalid: "telefon raqami noto'g'ri yozilgan",
  conversation_not_found: "mijoz bilan suhbat topilmadi",
  customer_in_exceptions: "mijoz istisnolar ro'yxatida",
  education_module_disabled: "Ta'lim moduli o'chirilgan",
  email_send_failed: "email serveri xatni qabul qilmadi",
  employee_email_failed: "email serveri xatni qabul qilmadi",
  employee_email_recipients_not_found: "email manzili bor xodim topilmadi",
  employee_recipients_not_found: "qabul qiluvchi xodim topilmadi",
  employee_sms_failed: "SMS provayder xabarni qabul qilmadi",
  employee_sms_provider_invalid: "SMS provayder sozlamasi noto'g'ri",
  employee_sms_provider_not_configured: "SMS provayder ulanmagan",
  employee_sms_recipients_phone_not_found: "xodimning telefon raqami kiritilmagan",
  internal_error: "ichki xato, administratorga ayting",
  internal_chat_id_required: "ichki chat tanlanmagan",
  internal_chat_not_found: "ichki chat topilmadi",
  invalid_config: "robot sozlamalari to'liq emas",
  invalid_owner: "mas'ul xodim topilmadi",
  lead_not_eligible: "mas'ul xodim allaqachon biriktirilgan",
  math_operand_invalid: "hisoblash uchun son topilmadi",
  no_members: "mos xodim topilmadi",
  no_online_members: "liniyada xodim yo'q",
  no_recipients: "qabul qiluvchi topilmadi",
  owner_not_found: "mas'ul xodim topilmadi",
  payment_method_missing: "to'lov usuli tanlanmagan",
  provider_runtime_not_configured: "to'lov provayderi ulanmagan",
  public_link_disabled: "hujjatning ochiq havolasi o'chirilgan",
  recipient_contact_missing: "mijoz kontakti kiritilmagan",
  sms_body_empty: "SMS matni bo'sh",
  sms_provider_invalid: "SMS provayder sozlamasi noto'g'ri",
  sms_provider_not_configured: "SMS provayder ulanmagan",
  sms_recipient_phone_missing: "mijozning telefon raqami kiritilmagan",
  sms_send_failed: "SMS provayder xabarni qabul qilmadi",
  source_id_required: "manba elementi tanlanmagan",
  target_deal_required: "maqsad bitim tanlanmagan",
  target_not_found: "maqsad element topilmadi",
  target_stage_not_found: "maqsad bosqich topilmadi",
  telegram_not_delivered: "xabar xodimga Telegram orqali yetib bormadi",
  user_not_member: "tanlangan xodim kompaniyada yo'q",
}

/** "Ma'lumot olish" robotlari o'qigan maydonlar; foydalanuvchi o'zi nomlagan maydon o'z nomi bilan chiqadi. */
const COLLECTED_FIELD_LABELS: Record<string, string> = {
  amountCents: "Summa",
  city: "Shahar",
  country: "Davlat",
  currency: "Valyuta",
  degree: "Daraja",
  description: "Tavsif",
  doneAt: "Bajarilgan vaqti",
  dueAt: "Muddati",
  education: "Ta'lim",
  email: "Email",
  faculty: "Fakultet",
  failureReason: "Sabab",
  isDone: "Bajarilgan",
  language: "Til",
  name: "Nomi",
  paymentLink: "To'lov havolasi",
  paymentResource: "To'lov",
  phone: "Telefon",
  products: "Mahsulotlar",
  program: "Dastur",
  provider: "Provayder",
  publicUrl: "Havola",
  reminderAt: "Eslatma vaqti",
  roleName: "Rol",
  serviceType: "Xizmat turi",
  status: "Holat",
  title: "Nomi",
  tuitionFee: "Kontrakt narxi",
  type: "Turi",
  university: "Universitet",
  valueCents: "Summa",
}

// Ro'yxat aniq: "taxId" kabi foydalanuvchi kiritgan maydonlar yashirilmasin
const TECHNICAL_FIELDS: ReadonlySet<string> = new Set([
  "id",
  "avatarUrl",
  "contactId",
  "dealId",
  "externalPaymentId",
  "key",
  "metadata",
  "orgUnitId",
  "ownerId",
  "paymentId",
  "paymentLinkId",
  "pipelineId",
  "productsConfigured",
  "reminderSent",
  "resourceType",
  "source",
  "sourceId",
  "sourceType",
  "stageId",
])

const COLLECTED_VALUE_LABELS: Record<string, Record<string, string>> = {
  failureReason: REASON_LABELS,
  status: {
    ...DEAL_STATUS_LABELS,
    ...LEAD_STATUS_LABELS,
    active: "Faol",
    created: "Yaratilgan",
    failed: "Xato",
    not_found: "Topilmadi",
    paid: "To'langan",
    pending: "Kutilmoqda",
  },
  type: { ...TASK_TYPE_LABELS, meet: "Uchrashuv", message: "Xabar" },
}

type DetailRow = { key: string; label: string; value: string }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

function formatCollectedValue(key: string, value: unknown): string {
  if (Array.isArray(value)) {
    return value.map((item) => formatCollectedValue(key, isRecord(item) ? item.name ?? item.title : item)).filter(Boolean).join(", ")
  }
  if (typeof value === "boolean") return value ? "Ha" : "Yo'q"
  if (typeof value === "number") return new Intl.NumberFormat(UZ_NUMBER_LOCALE).format(key.endsWith("Cents") ? value / 100 : value)
  if (typeof value !== "string") return ""
  if (/^\d{4}-\d{2}-\d{2}T/.test(value)) return formatUzDate(value, { time: true })
  return COLLECTED_VALUE_LABELS[key]?.[value] ?? value
}

function getCollectedRows(values: Record<string, unknown>, path: string, parentLabel?: string): DetailRow[] {
  return Object.entries(values).flatMap(([key, value]) => {
    if (TECHNICAL_FIELDS.has(key)) return []
    const ownLabel = COLLECTED_FIELD_LABELS[key] ?? key
    const label = !parentLabel ? ownLabel : key === "name" ? parentLabel : `${parentLabel}, ${ownLabel.toLowerCase()}`
    // "Ta'lim" faqat guruh: ichidagi "Universitet", "Dastur" o'zi tushunarli
    if (isRecord(value)) return getCollectedRows(value, `${path}.${key}`, key === "education" ? undefined : label)
    const text = formatCollectedValue(key, value)
    return text ? [{ key: `${path}.${key}`, label, value: text }] : []
  })
}

function describeReason(text: string, hideUnknown: boolean): string {
  // Hujjat ikkala yo'l bilan ham ketmasa: "email: <kod>; sms: <kod>"
  if (/^email: .+; sms: /.test(text)) {
    return text
      .split("; ")
      .map((part) => part.replace(/^(email|sms): (.*)$/, (_match, channel: string, code: string) => `${channel === "sms" ? "SMS" : "email"}: ${describeReason(code, true)}`))
      .join("; ")
  }
  const known = REASON_LABELS[text] ?? REASON_LABELS[text.split(":")[0]]
  return known ?? (hideUnknown || /^[a-z0-9]+(_[a-z0-9]+)+(:|$)/.test(text) ? REASON_LABELS.internal_error : text)
}

export function isAutomationEvent(type: string): boolean {
  return type.startsWith("automation.")
}

export function getAutomationEventText(type: string): string {
  return EVENT_LABELS[type.slice("automation.".length)] ?? "Robot amal bajardi"
}

export function getAutomationEventDetails(payload: Record<string, unknown>): DetailRow[] {
  return Object.entries(payload).flatMap(([key, value]) => {
    if ((key === "values" || key === "fields") && isRecord(value)) {
      const rows = getCollectedRows(value, key)
      return rows.length > 0 ? rows : [{ key, label: "Natija", value: "ma'lumot topilmadi" }]
    }
    const label = DETAIL_LABELS[key]
    if (!label || (typeof value !== "string" && typeof value !== "number") || value === "") return []
    const text = String(value)
    // "error" - tizim yozgan sabab (eski yozuvlarda xom matn ham bor), "reason" ni esa foydalanuvchi ham kiritishi mumkin
    return [{ key, label, value: key === "error" || key === "reason" ? describeReason(text, key === "error") : text }]
  })
}
