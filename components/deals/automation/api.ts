import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"
import { apiErrorText } from "@/lib/shared/api-error-text"
import type {
  AutomationCatalogGroup,
  AutomationCatalogItem,
  AutomationConfigRecord,
  AutomationDraft,
  AutomationRuleApi,
  AutomationRunApi,
} from "./types"

interface CatalogResponse {
  groups: AutomationCatalogGroup[]
  items: AutomationCatalogItem[]
}

interface CreateRulePayload {
  pipelineId: string
  stageId: string
  name: string
  kind: AutomationDraft["kind"]
  groupKey: AutomationDraft["groupKey"]
  triggerType: AutomationDraft["triggerType"]
  triggerConfigJson: AutomationConfigRecord
  enabled: boolean
  actions: Array<{
    type: NonNullable<AutomationDraft["actionType"]>
    configJson: AutomationConfigRecord
    order: number
  }>
}

type UpdateRulePayload = Partial<CreateRulePayload>

interface RuleErrorBody {
  error?: string
  /** Kalit — maydon yo‘li, masalan "actions.0.configJson.url" */
  issues?: Record<string, string[]>
}

const FIELD_LABELS: Record<string, string> = {
  afterMinutes: "Kutish vaqti",
  amountCents: "Summa",
  body: "Xabar matni",
  chatId: "Chat ID",
  comment: "Izoh",
  currency: "Valyuta",
  delayMinutes: "Kutish vaqti",
  description: "Tavsif",
  discountPercent: "Chegirma",
  dueInMinutes: "Necha daqiqadan keyin",
  durationMinutes: "Davomiyligi",
  expiresInMinutes: "Muddati",
  field: "Maydon nomi",
  fieldsText: "Maydonlar",
  itemKey: "Element kaliti",
  keywords: "Kalit so‘zlar",
  left: "Chap qiymat",
  length: "Uzunligi",
  listKey: "Ro‘yxat kaliti",
  message: "Xabar matni",
  minAmountCents: "Minimal summa",
  minimumDocumentCount: "Imzolangan hujjatlar soni",
  minPreviousDeals: "Oldingi bitimlar soni",
  name: "Nomi",
  observerUserIds: "Kuzatuvchilar",
  orgUnitId: "Bo‘lim",
  ownerId: "Mas’ul xodim",
  phone: "Telefon",
  pipelineId: "Voronka",
  priceCents: "Narx",
  quantity: "Miqdor",
  reason: "Sabab",
  recipientId: "Qabul qiluvchi",
  recipientUserIds: "Xodimlar",
  reminderInMinutes: "Eslatma vaqti",
  resourceKey: "Resurs kaliti",
  resultKey: "Natija kaliti",
  right: "O‘ng qiymat",
  roleName: "Rol nomi",
  stageId: "Bosqich",
  startsInMinutes: "Boshlanish vaqti",
  subject: "Mavzu",
  tag: "Teg",
  targetPipelineId: "Maqsad voronka",
  targetStageId: "Maqsad bosqich",
  taskId: "Vazifa ID",
  title: "Sarlavha",
  titleTemplate: "Nomi shabloni",
  to: "Email",
  toStatus: "Yangi holat",
  url: "Webhook URL (internetdan ochiq, to‘liq manzil)",
  userId: "Xodim",
  value: "Qiymat",
  valuesText: "Maydonlar",
}

export async function fetchAutomationCatalog(): Promise<CatalogResponse> {
  const res = await fetch("/api/automations/catalog")
  if (!res.ok) throw new Error("Automation catalogni yuklab bo‘lmadi")
  return (await res.json()) as CatalogResponse
}

export async function fetchAutomationRules(pipelineId: string): Promise<AutomationRuleApi[]> {
  const res = await fetch(`/api/automations/rules?pipelineId=${encodeURIComponent(pipelineId)}`)
  if (!res.ok) throw new Error("Automation qoidalarni yuklab bo‘lmadi")
  return (await res.json()) as AutomationRuleApi[]
}

export async function fetchAutomationTestRuns(ruleId?: string): Promise<AutomationRunApi[]> {
  const query = ruleId ? `?ruleId=${encodeURIComponent(ruleId)}` : ""
  const res = await fetch(`/api/automations/test-runs${query}`)
  if (!res.ok) throw new Error("Test loglarni yuklab bo‘lmadi")
  return (await res.json()) as AutomationRunApi[]
}

/** Bo‘sh qoldirilgan maydon "kiritilmagan" degani; faqat o‘zgaruvchi qiymati bo‘sh matn bo‘lishi mumkin. */
function withoutEmptyValues(config: AutomationConfigRecord): AutomationConfigRecord {
  return Object.fromEntries(Object.entries(config).filter(([key, value]) => value !== "" || key === "value"))
}

function toRequestInit(method: "POST" | "PATCH", payload: UpdateRulePayload): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...payload,
      ...(payload.triggerConfigJson ? { triggerConfigJson: withoutEmptyValues(payload.triggerConfigJson) } : {}),
      ...(payload.actions
        ? { actions: payload.actions.map((action) => ({ ...action, configJson: withoutEmptyValues(action.configJson) })) }
        : {}),
    }),
  }
}

/** Server xatosini foydalanuvchi tushunadigan matnga aylantiradi: qaysi maydon noto‘g‘ri ekani ko‘rinadi. */
export function describeRuleError(data: RuleErrorBody, fallback: string): string {
  const fields = Object.keys(data.issues ?? {}).map((path) => {
    const key = path.split(".").filter((part) => !/^\d*$/.test(part)).pop()
    return key ? FIELD_LABELS[key] ?? key : "Robot sozlamalari"
  })
  if (fields.length > 0) return `To‘ldirilmagan yoki noto‘g‘ri maydon: ${[...new Set(fields)].join(", ")}`
  if (data.error?.startsWith("Missing permission")) return "Bu amal uchun ruxsatingiz yo‘q"
  return data.error ? apiErrorText(data.error) : fallback
}

async function readRuleError(res: Response, fallback: string): Promise<Error> {
  const data = (await res.json().catch(() => ({}))) as RuleErrorBody
  return new Error(describeRuleError(data, fallback))
}

export async function createAutomationRule(payload: CreateRulePayload): Promise<AutomationRuleApi> {
  const res = await fetchWithCsrf("/api/automations/rules", toRequestInit("POST", payload))
  if (!res.ok) throw await readRuleError(res, "Automation qoida yaratilmadi")
  return (await res.json()) as AutomationRuleApi
}

export async function updateAutomationRule(id: string, payload: UpdateRulePayload): Promise<AutomationRuleApi> {
  const res = await fetchWithCsrf(`/api/automations/rules/${id}`, toRequestInit("PATCH", payload))
  if (!res.ok) throw await readRuleError(res, "Automation qoida o‘zgartirilmadi")
  return (await res.json()) as AutomationRuleApi
}

export async function deleteAutomationRule(id: string): Promise<void> {
  const res = await fetchWithCsrf(`/api/automations/rules/${id}`, { method: "DELETE" })
  if (!res.ok) throw await readRuleError(res, "Automation qoida o‘chirilmadi")
}

export async function runAutomationDryTest(id: string): Promise<AutomationRunApi> {
  const res = await fetchWithCsrf(`/api/automations/rules/${id}/test`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ entityType: "deal", inputJson: { dryRun: true } }),
  })
  if (!res.ok) throw new Error("Test rejimini ishga tushirib bo‘lmadi")
  return (await res.json()) as AutomationRunApi
}
