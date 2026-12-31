import { t } from "@/lib/i18n"

const GONE = "U o'chirilgan bo'lishi mumkin."
const RELOAD = "Sahifani yangilab, qayta urinib ko'ring."
const INVALID_FIELDS = "Maydonlar noto'g'ri to'ldirilgan."
const LIMITED = "So'rovlar soni oshib ketdi. Birozdan keyin qayta urinib ko'ring."

/** Route va xizmatlar ichida inglizcha yozilgan sabablarning foydalanuvchiga ko'rinadigan matni */
export const API_ERROR_TEXT: Record<string, string> = {
  // Brauzer "csrf" so'zini ko'rsa, tokenni yangilab so'rovni takrorlaydi: so'z matnda qolishi shart
  "Invalid CSRF token": `Sessiya yangilanmadi (CSRF). ${RELOAD}`,
  Unauthorized: t("auth.sessionExpired"),
  "Invalid body": INVALID_FIELDS,
  "Invalid request body": INVALID_FIELDS,
  "Invalid JSON body": INVALID_FIELDS,
  "Validation failed": INVALID_FIELDS,
  "Invalid query": "Qidiruv shartlari noto'g'ri. Filtrlarni tekshiring.",
  "Invalid search parameters": "Qidiruv shartlari noto'g'ri. Filtrlarni tekshiring.",
  "Invalid search params": "Qidiruv shartlari noto'g'ri. Filtrlarni tekshiring.",
  "File too large": "Fayl hajmi juda katta.",
  "File type not allowed": "Bu turdagi faylni yuborib bo'lmaydi.",
  "No file uploaded": "Fayl tanlanmagan.",
  "Message content is empty": "Xabar matni bo'sh.",
  "Message text or attachment is required": "Xabar matnini yozing yoki fayl biriktiring.",
  "Message external ID not found": "Xabar kanalda topilmadi.",
  "Conversation not found": `Chat topilmadi. ${GONE}`,
  "Contact not found": `Mijoz topilmadi. ${GONE}`,
  "Lead not found": `Lid topilmadi. ${GONE}`,
  "Lead source not found": "Tanlangan manba topilmadi.",
  "Deal not found": `Bitim topilmadi. ${GONE}`,
  "One or more deals not found": `Tanlangan bitimlardan biri topilmadi. ${RELOAD}`,
  "Pipeline not found": `Voronka topilmadi. ${GONE}`,
  "Stage not found": `Tanlangan bosqich topilmadi. ${RELOAD}`,
  "Invalid stage": `Tanlangan bosqich topilmadi. ${RELOAD}`,
  "Stage does not belong to pipeline": "Tanlangan bosqich bu voronkaga tegishli emas.",
  "Provide a stage in the target pipeline": "Yangi voronkadagi bosqichni tanlang.",
  "Owner not in workspace": "Tanlangan mas'ul endi xodimlar ro'yxatida yo'q.",
  "Workspace not found": "Ish maydoni topilmadi.",
  "User not found": `Foydalanuvchi topilmadi. ${GONE}`,
  "Sales script not found": `Skript topilmadi. ${GONE}`,
  "Service type not found": "Tanlangan xizmat yo'nalishi topilmadi.",
  "University not found": "Tanlangan universitet topilmadi.",
  "Faculty not found": "Tanlangan fakultet topilmadi.",
  "Program not found": "Tanlangan dastur topilmadi.",
  "Program not found or does not belong to the selected university": "Tanlangan dastur bu universitetga tegishli emas.",
  "Selected university is inactive": "Tanlangan universitet faol emas.",
  "Selected program is inactive": "Tanlangan dastur faol emas.",
  "Selected faculty does not belong to the selected university": "Tanlangan fakultet bu universitetga tegishli emas.",
  "Selected program does not belong to the selected university": "Tanlangan dastur bu universitetga tegishli emas.",
  "Selected program does not belong to the selected faculty": "Tanlangan dastur bu fakultetga tegishli emas.",
  "Forbidden: No edit access": "Sizda bitimni tahrirlash huquqi yo'q.",
  "Forbidden: No delete access": "Sizda bitimni o'chirish huquqi yo'q.",
  "Forbidden: No access to contact": "Bu mijozga ruxsatingiz yo'q.",
  "Forbidden: No access to deal": "Bu bitimga ruxsatingiz yo'q.",
  "Forbidden: No access to this deal": "Bu bitimga ruxsatingiz yo'q.",
  "Forbidden: No access to one or more deals": "Tanlanganlar orasida siz o'zgartira olmaydigan bitim bor.",
  "Forbidden: Pipeline outside of your org scope": "Bu voronka sizning bo'limingizga tegishli emas.",
  "Forbidden: Stage outside of your org scope": "Tanlangan bosqich sizning bo'limingizga tegishli emas.",
  "No permission to edit this contact": "Sizda bu mijozni tahrirlash huquqi yo'q.",
  "No permission to edit this deal": "Sizda bitimni tahrirlash huquqi yo'q.",
  "No permission to edit this lead": "Sizda bu lidni tahrirlash huquqi yo'q.",
  "No permission to delete this lead": "Sizda bu lidni o'chirish huquqi yo'q.",
  "No permission to convert this lead": "Sizda bu lidni bitimga o'tkazish huquqi yo'q.",
  "No access to this lead": "Bu lidga ruxsatingiz yo'q.",
  "Admin cannot be deleted": "Administratorni o'chirib bo'lmaydi.",
  "No changes provided": "Hech narsa o'zgartirilmagan.",
  "SleekFlow integration disabled": "SleekFlow integratsiyasi o'chirilgan.",
  "Page access token not available": "Facebook sahifasiga ruxsat olinmadi. Ulanishni boshidan boshlang.",
  "Selected account is not a Zernio inbox account": "Tanlangan akkaunt orqali fayl yuborib bo'lmaydi.",
}

/** Ro'yxatda yo'q inglizcha sabablar: aniq matn bo'lmasa ham o'zbekcha umumiy sabab chiqadi */
const ERROR_PATTERNS: [RegExp, string][] = [
  [/^(too many requests|rate limit)/i, LIMITED],
  [/^(internal (server )?error|unknown error|an unexpected error)/i, t("errors.serverError")],
  [/ not configured$/, "Bu xizmat serverda sozlanmagan. Administratorga murojaat qiling."],
  [/^State |expired state$|^Selection mismatch$/, "Ulanish vaqti tugagan. Ulanishni boshidan boshlang."],
  [/^([a-z]+ )*not found\b/i, `Ma'lumot topilmadi. ${GONE}`],
  [/^(Invalid|Unknown|Unsupported) |^[\w ]+ ((is|are) )?required\b|^[\w ]+ cannot be empty$/, `So'rov noto'g'ri yoki to'liq emas. ${RELOAD}`],
  [/^(Failed|Unable|Could not) (to )?\w|^[A-Z][\w ]+ (failed|timed out|timeout)$/, "Amalni bajarib bo'lmadi. Birozdan keyin qayta urinib ko'ring."],
]

const RESOURCE_LABELS: Record<string, string> = {
  settings: "sozlamalar",
  pipelines: "voronkalar",
  deal_stages: "bitim bosqichlari",
  lead_stages: "lid bosqichlari",
  stages: "bosqichlar",
  deals: "bitimlar",
  contacts: "kontaktlar",
  leads: "lidlar",
  inbox: "xabarlar",
  analytics: "analitika",
  members: "xodimlar",
  workflows: "jarayonlar",
  reports: "hisobotlar",
  universities: "universitetlar",
  applications: "arizalar",
  automations: "avtomatizatsiyalar",
  tasks: "vazifalar",
  workspace: "ish maydoni",
}

const ACTION_LABELS: Record<string, string> = {
  view: "ko'rish",
  view_all: "barchasini ko'rish",
  create: "yaratish",
  create_all: "barchasi uchun yaratish",
  edit: "tahrirlash",
  edit_all: "barchasini tahrirlash",
  delete: "o'chirish",
  delete_all: "barchasini o'chirish",
  export: "eksport qilish",
  manage: "boshqarish",
}

// 403 javobidagi inglizcha rad sabablari; o'zbekcha sabab esa o'zgarishsiz ko'rsatiladi
const ENGLISH_DENIAL_PATTERN = /\b(forbidden|permission|access|only|not|cannot|missing|invalid|csrf)\b/i

/** "Missing permission: inbox:create" matnidagi ruxsat kodi: "inbox:create" */
export function missingPermissionCode(message: string): string | undefined {
  return /missing permission:?\s*([a-z_]+:[a-z_]+)/i.exec(message)?.[1].toLowerCase()
}

/** Inglizcha API sababini o'zbekchaga aylantiradi; o'zbekcha matn va mashina kodlari o'zgarmaydi */
export function apiErrorText(message: string, status?: number): string {
  const trimmed = message.trim()

  const permission = missingPermissionCode(trimmed)
  if (permission) {
    // "Xabarlar bo'limini yaratish" xabar yozayotgan odamga hech narsa demaydi
    if (permission === "inbox:create") return "Sizda xabar yuborish huquqi yo'q."
    const [resource, action] = permission.split(":")
    return `Sizda ${RESOURCE_LABELS[resource] ?? resource} bo'limini ${ACTION_LABELS[action] ?? action} huquqi yo'q.`
  }

  if (Object.hasOwn(API_ERROR_TEXT, trimmed)) return API_ERROR_TEXT[trimmed]

  if (status === 401 && /unauthorized|autentifikatsiya|avtorizatsiya/i.test(trimmed)) {
    return t("auth.sessionExpired")
  }

  if ((status === 403 && ENGLISH_DENIAL_PATTERN.test(trimmed)) || /forbidden|permission/i.test(trimmed)) {
    return t("errors.forbidden")
  }

  return ERROR_PATTERNS.find(([pattern]) => pattern.test(trimmed))?.[1] ?? message
}

/** Xato javobi tanasining o'zbekcha nusxasi; almashtiradigan narsa bo'lmasa — null */
export async function localizedErrorBody(response: Response): Promise<Record<string, unknown> | null> {
  if (response.status < 400 || !response.headers.get("content-type")?.includes("application/json")) return null

  const body = (await response.clone().json().catch(() => null)) as Record<string, unknown> | null
  if (typeof body?.error !== "string") return null

  const error = apiErrorText(body.error, response.status)
  if (error === body.error) return null

  const permission = missingPermissionCode(body.error)
  return { ...body, error, ...(permission && { permission }) }
}
