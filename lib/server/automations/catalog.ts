import type { ActionType, AutomationCatalogGroupKey, AutomationRuleKind, TriggerType } from "@/lib/types/automation"

export interface AutomationCatalogItem {
  id: string
  kind: AutomationRuleKind
  groupKey: AutomationCatalogGroupKey
  title: string
  description: string
  triggerType: TriggerType
  actionType?: ActionType
  defaultTriggerConfig: Record<string, string | number | boolean | null>
  defaultActionConfig?: Record<string, string | number | boolean | null>
  badge?: string
}

export interface AutomationCatalogGroup {
  key: AutomationCatalogGroupKey
  title: string
  description: string
}

export const automationCatalogGroups: AutomationCatalogGroup[] = [
  {
    key: "new",
    title: "Yangi robotlar va triggerlar",
    description: "Eng ko‘p ishlatiladigan CRM avtomatizatsiyalari.",
  },
  {
    key: "recent",
    title: "So‘nggi",
    description: "Yaqinda sozlangan robotlar uchun tezkor shablonlar.",
  },
  {
    key: "customer_communication",
    title: "Mijoz bilan aloqa",
    description: "SMS, email va kanal xabarlari orqali mijozga javob berish.",
  },
  {
    key: "employee_alerts",
    title: "Xodim ogohlantirishlari",
    description: "Mas’ul xodimga notification, vazifa yoki eslatma yuborish.",
  },
  {
    key: "routing_control",
    title: "Yo‘naltirish va nazorat",
    description: "Lid yoki bitimni mas’ulga, navbatga yoki boshqa bosqichga yo‘naltirish.",
  },
  {
    key: "tasks",
    title: "Vazifalar",
    description: "Qo‘ng‘iroq, uchrashuv, xabar va follow-up vazifalarini yaratish.",
  },
  {
    key: "webhook",
    title: "Webhook",
    description: "Tashqi servisga xavfsiz webhook yuborish.",
  },
]

export const automationCatalogItems: AutomationCatalogItem[] = [
  {
    id: "notify_owner_on_stage_entry",
    kind: "rule",
    groupKey: "new",
    title: "Bosqichga kirganda xodimni ogohlantirish",
    description: "Bitim tanlangan bosqichga kirganda mas’ul xodimga notification yuboradi.",
    triggerType: "stage_entry",
    actionType: "send_notification",
    defaultTriggerConfig: {},
    defaultActionConfig: { title: "Yangi harakat kerak", message: "Bitim yangi bosqichga kirdi." },
    badge: "robot",
  },
  {
    id: "round_robin_operator",
    kind: "rule",
    groupKey: "routing_control",
    title: "Online operatorlarga navbat bilan taqsimlash",
    description: "Yangi lidni liniyada turgan Operator rolidagi xodimlarga round-robin beradi.",
    triggerType: "lead_created",
    actionType: "assign_round_robin_online",
    defaultTriggerConfig: {},
    defaultActionConfig: { roleName: "Operator", requireOnline: true },
    badge: "presence",
  },
  {
    id: "send_sms_on_stage_entry",
    kind: "rule",
    groupKey: "customer_communication",
    title: "Bosqichga kirganda SMS yuborish",
    description: "Mijozga SMS matnini yuboradi. Test rejimida real SMS ketmaydi.",
    triggerType: "stage_entry",
    actionType: "send_sms",
    defaultTriggerConfig: {},
    defaultActionConfig: { phone: "", body: "Assalomu alaykum, siz bilan tez orada bog‘lanamiz." },
    badge: "sms",
  },
  {
    id: "send_email_on_stage_entry",
    kind: "rule",
    groupKey: "customer_communication",
    title: "Email yuborish",
    description: "Bosqichga kirganda mijoz yoki ko‘rsatilgan emailga xabar yuboradi.",
    triggerType: "stage_entry",
    actionType: "send_email",
    defaultTriggerConfig: {},
    defaultActionConfig: { to: "", subject: "CRMFY xabari", body: "Assalomu alaykum." },
  },
  {
    id: "send_channel_message",
    kind: "rule",
    groupKey: "customer_communication",
    title: "Chat kanaliga xabar yuborish",
    description: "Bitimga bog‘langan oxirgi suhbatga javob xabarini navbatga qo‘yadi.",
    triggerType: "stage_entry",
    actionType: "send_message",
    defaultTriggerConfig: {},
    defaultActionConfig: { body: "Assalomu alaykum, murojaatingiz qabul qilindi." },
  },
  {
    id: "create_followup_task",
    kind: "rule",
    groupKey: "tasks",
    title: "Follow-up vazifa yaratish",
    description: "Mas’ul xodimga qo‘ng‘iroq yoki xabar vazifasini yaratadi.",
    triggerType: "stage_entry",
    actionType: "create_task",
    defaultTriggerConfig: {},
    defaultActionConfig: { type: "call", dueInMinutes: 30 },
  },
  {
    id: "wait_then_notify",
    kind: "rule",
    groupKey: "employee_alerts",
    title: "Kutish va keyin ogohlantirish",
    description: "Tanlangan daqiqadan keyin keyingi robotlarni davom ettirish uchun wait-delay yaratadi.",
    triggerType: "stage_entry",
    actionType: "wait_delay",
    defaultTriggerConfig: {},
    defaultActionConfig: { delayMinutes: 60 },
    badge: "delay",
  },
  {
    id: "move_stage_by_customer_message",
    kind: "trigger",
    groupKey: "new",
    title: "Mijoz xabar yozganda bosqichga o‘tkazish",
    description: "Mijozdan xabar kelganda CRM item’ni shu ustundagi bosqichga o‘tkazadi.",
    triggerType: "message_received",
    defaultTriggerConfig: {},
    badge: "trigger",
  },
  {
    id: "move_stage_by_first_message",
    kind: "trigger",
    groupKey: "customer_communication",
    title: "Birinchi xabar kelganda bosqichga o‘tkazish",
    description: "Suhbatdagi birinchi mijoz xabari kelganda bosqichga o‘tkazadi.",
    triggerType: "first_message_received",
    defaultTriggerConfig: { onlyFirst: true },
    badge: "trigger",
  },
  {
    id: "missed_call_trigger",
    kind: "trigger",
    groupKey: "routing_control",
    title: "Javobsiz qo‘ng‘iroqda bosqichga o‘tkazish",
    description: "Call metadata mavjud bo‘lsa, missed call signalida bitimni shu bosqichga o‘tkazadi.",
    triggerType: "call_missed",
    defaultTriggerConfig: {},
    badge: "call",
  },
  {
    id: "webhook_on_stage_entry",
    kind: "rule",
    groupKey: "webhook",
    title: "Webhook yuborish",
    description: "Bosqichga kirganda tashqi tizimga xavfsiz webhook navbatini yaratadi.",
    triggerType: "stage_entry",
    actionType: "send_webhook",
    defaultTriggerConfig: {},
    defaultActionConfig: { url: "" },
  },
  {
    id: "timeline_comment",
    kind: "rule",
    groupKey: "employee_alerts",
    title: "Timeline izoh qo‘shish",
    description: "Bitim tarixida avtomatizatsiya izohini saqlaydi.",
    triggerType: "stage_entry",
    actionType: "add_timeline_comment",
    defaultTriggerConfig: {},
    defaultActionConfig: { comment: "Robot avtomatik izoh qo‘shdi." },
  },
]
