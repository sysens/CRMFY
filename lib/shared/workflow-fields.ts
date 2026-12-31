type WorkflowFields = Readonly<Record<string, string>>

const TRIGGER_ENTITIES: Readonly<Record<string, string>> = {
  deal_created: "deal",
  deal_stage_changed: "deal",
  lead_created: "lead",
  application_status_changed: "application",
  visa_status_changed: "visa_application",
  deadline_approaching: "deadline",
}

export const WORKFLOW_ENTITY_LABELS: Readonly<Record<string, string>> = {
  deal: "Bitim",
  lead: "Lid",
  application: "Ariza",
  visa_application: "Viza",
  deadline: "Muddat",
}

/** "Shart" qadami o'qiy oladigan maydonlar — `resolveEntitySnapshot` yuklaydigan qiymatlar bilan bir xil bo'lishi kerak. */
const CONDITION_FIELDS: Readonly<Record<string, WorkflowFields>> = {
  deal: {
    status: "Status",
    title: "Nomi",
    valueCents: "Summa",
    currency: "Valyuta (UZS, USD)",
    tags: "Teglar",
    priority: "Muhimlik",
    leadSource: "Manba kodi (masalan, instagram)",
    email: "Mijoz emaili",
    stageId: "Bosqich ID",
    pipelineId: "Voronka ID",
  },
  lead: {
    status: "Status",
    title: "Sarlavha",
    name: "To'liq ism",
    firstName: "Ism",
    lastName: "Familiya",
    phone: "Telefon",
    email: "Email",
    leadSource: "Manba kodi (masalan, instagram)",
    leadSourceId: "Manba ID",
  },
  application: { status: "Status", visaStatus: "Viza statusi", email: "Mijoz emaili" },
  visa_application: { status: "Status", applicationStatus: "Ariza statusi", email: "Mijoz emaili" },
  deadline: {
    title: "Nomi",
    type: "Turi",
    dueDate: "Muddat sanasi",
    isCompleted: "Bajarilgan",
    email: "Mijoz emaili",
  },
}

/** "Maydonni o'zgartirish" qadami o'zgartira oladigan maydonlar — `setEntityField` bilan bir xil bo'lishi kerak. */
const SETTABLE_FIELDS: Readonly<Record<string, WorkflowFields>> = {
  deal: {
    status: "Status",
    title: "Nomi",
    priority: "Muhimlik",
    leadSource: "Manba",
    utmSource: "UTM manba",
    utmCampaign: "UTM kampaniya",
  },
  lead: { status: "Status", title: "Sarlavha", name: "To'liq ism", phone: "Telefon", email: "Email" },
  application: { status: "Status" },
  visa_application: { status: "Status" },
  deadline: {},
}

/** `form.comment` → `form.`: qiymat yozuvda emas, hodisa yoki forma javobida turadi va nomi oldindan ma'lum emas. */
export function getDynamicFieldPrefix(field: string): string | null {
  return ["payload.", "form."].find((prefix) => field.startsWith(prefix)) ?? null
}

/** Bitim yoki lid tarixida ko'rinadigan maydon nomi. */
export function getWorkflowFieldLabel(entityType: string, field: string): string {
  return SETTABLE_FIELDS[entityType]?.[field] ?? field
}

/** Trigger yozuvi uchun qadamda ishlatsa bo'ladigan maydonlar (nom → yorliq). */
export function getWorkflowFields(nodeType: "condition" | "set_field", triggerType: string): WorkflowFields {
  const fields = nodeType === "condition" ? CONDITION_FIELDS : SETTABLE_FIELDS
  return fields[TRIGGER_ENTITIES[triggerType] ?? ""] ?? {}
}
