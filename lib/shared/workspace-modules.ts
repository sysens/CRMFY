/**
 * Workspace modullari va sanoat (industry) presetlari.
 *
 * CRM yadrosi (lidlar, bitimlar, kontaktlar, inbox, vazifalar, analitika,
 * avtomatlashtirish) har doim yoqilgan. Sohaga xos funksiyalar esa ixtiyoriy
 * modul sifatida workspace darajasida yoqiladi/o'chiriladi.
 *
 * Bu fayl client va server uchun umumiy — server-only import qilmang.
 */

export const WORKSPACE_MODULE_KEYS = ["education", "tr_residence"] as const
export type WorkspaceModuleKey = (typeof WORKSPACE_MODULE_KEYS)[number]

export interface WorkspaceModuleDefinition {
  key: WorkspaceModuleKey
  label: string
  description: string
  /** RBAC resurslari — modul o'chiq bo'lsa ruxsatlar matritsasida ko'rsatilmaydi */
  permissionResources: readonly string[]
}

export const WORKSPACE_MODULES: Record<WorkspaceModuleKey, WorkspaceModuleDefinition> = {
  education: {
    key: "education",
    label: "Ta'lim va xorijda o'qish",
    description:
      "Universitetlar, fakultetlar, dasturlar, arizalar (hujjatlar), viza jarayoni va talabalar ro'yxati.",
    permissionResources: ["applications", "universities"],
  },
  tr_residence: {
    key: "tr_residence",
    label: "Turkiya yashash ruxsatnomasi",
    description:
      "e-ikamet randevu PDF'idan ma'lumotlarni o'qish, mijoz randevu ma'lumotlari va Ozpermit mijoz portali integratsiyasi.",
    permissionResources: [],
  },
}

export function isWorkspaceModuleKey(value: unknown): value is WorkspaceModuleKey {
  return typeof value === "string" && (WORKSPACE_MODULE_KEYS as readonly string[]).includes(value)
}

export function normalizeEnabledModules(value: unknown): WorkspaceModuleKey[] {
  if (!Array.isArray(value)) return []
  const unique = new Set<WorkspaceModuleKey>()
  for (const item of value) {
    if (isWorkspaceModuleKey(item)) unique.add(item)
  }
  return [...unique]
}

export function isModuleEnabled(
  enabledModules: readonly string[] | null | undefined,
  module: WorkspaceModuleKey
): boolean {
  return Array.isArray(enabledModules) && enabledModules.includes(module)
}

/** Biror modulga tegishli barcha RBAC resurslari (tez tekshiruv uchun) */
export const MODULE_PERMISSION_RESOURCES: ReadonlySet<string> = new Set(
  WORKSPACE_MODULE_KEYS.flatMap((key) => WORKSPACE_MODULES[key].permissionResources)
)

/** Modul o'chiq bo'lganda yashirilishi kerak bo'lgan RBAC resurslari */
export function getDisabledPermissionResources(
  enabledModules: readonly string[] | null | undefined
): Set<string> {
  const hidden = new Set<string>()
  for (const key of WORKSPACE_MODULE_KEYS) {
    if (!isModuleEnabled(enabledModules, key)) {
      for (const resource of WORKSPACE_MODULES[key].permissionResources) hidden.add(resource)
    }
  }
  return hidden
}

// ---------------------------------------------------------------------------
// Sanoat presetlari
// ---------------------------------------------------------------------------

export interface IndustryStageTemplate {
  name: string
  color: string
  stageType?: "normal" | "won" | "lost"
}

export interface IndustryPreset {
  key: string
  label: string
  description: string
  modules: readonly WorkspaceModuleKey[]
  pipelineName: string
  stages: readonly IndustryStageTemplate[]
}

const WON = { name: "Muvaffaqiyatli", color: "#22c55e", stageType: "won" } as const
const LOST = { name: "Yopilgan va amalga oshmagan", color: "#ef4444", stageType: "lost" } as const

export const INDUSTRY_PRESETS = [
  {
    key: "general",
    label: "Umumiy biznes",
    description: "Har qanday soha uchun universal savdo voronkasi.",
    modules: [],
    pipelineName: "Savdo",
    stages: [
      { name: "Yangi so'rov", color: "#3b82f6" },
      { name: "Aloqa o'rnatildi", color: "#06b6d4" },
      { name: "Ehtiyoj aniqlandi", color: "#8b5cf6" },
      { name: "Taklif yuborildi", color: "#f59e0b" },
      { name: "Muzokara", color: "#f97316" },
      WON,
      LOST,
    ],
  },
  {
    key: "education_consulting",
    label: "Ta'lim konsaltingi",
    description: "Xorijda o'qish, universitetlarga hujjat topshirish va viza jarayonlari.",
    modules: ["education", "tr_residence"],
    pipelineName: "Savdo",
    stages: [
      { name: "Yangi so'rov", color: "#3b82f6" },
      { name: "Konsultatsiya", color: "#06b6d4" },
      { name: "Shartnoma", color: "#8b5cf6" },
      { name: "To'lov", color: "#f59e0b" },
      { name: "Hujjatlar topshirildi", color: "#f97316" },
      WON,
      LOST,
    ],
  },
  {
    key: "services",
    label: "Xizmat ko'rsatish",
    description: "Agentliklar, ta'mirlash, go'zallik, konsalting va boshqa xizmatlar.",
    modules: [],
    pipelineName: "Buyurtmalar",
    stages: [
      { name: "Yangi buyurtma", color: "#3b82f6" },
      { name: "Kelishildi", color: "#06b6d4" },
      { name: "Bajarilmoqda", color: "#8b5cf6" },
      { name: "To'lov kutilmoqda", color: "#f59e0b" },
      WON,
      LOST,
    ],
  },
  {
    key: "retail",
    label: "Savdo va e-commerce",
    description: "Onlayn do'konlar, ulgurji va chakana savdo.",
    modules: [],
    pipelineName: "Buyurtmalar",
    stages: [
      { name: "Yangi buyurtma", color: "#3b82f6" },
      { name: "Tasdiqlandi", color: "#06b6d4" },
      { name: "Yig'ilmoqda", color: "#8b5cf6" },
      { name: "Yetkazilmoqda", color: "#f59e0b" },
      WON,
      LOST,
    ],
  },
  {
    key: "real_estate",
    label: "Ko'chmas mulk",
    description: "Agentliklar va quruvchilar uchun obyekt sotuvi va ijarasi.",
    modules: [],
    pipelineName: "Mulk sotuvi",
    stages: [
      { name: "Yangi so'rov", color: "#3b82f6" },
      { name: "Obyekt tanlash", color: "#06b6d4" },
      { name: "Ko'rik", color: "#8b5cf6" },
      { name: "Bron", color: "#f59e0b" },
      { name: "Shartnoma", color: "#f97316" },
      WON,
      LOST,
    ],
  },
  {
    key: "b2b",
    label: "B2B savdo",
    description: "Kompaniyalarga mahsulot va xizmat sotish, uzun savdo sikli.",
    modules: [],
    pipelineName: "B2B savdo",
    stages: [
      { name: "Kvalifikatsiya", color: "#3b82f6" },
      { name: "Uchrashuv", color: "#06b6d4" },
      { name: "Tijoriy taklif", color: "#8b5cf6" },
      { name: "Kelishuv", color: "#f59e0b" },
      { name: "Shartnoma imzolash", color: "#f97316" },
      WON,
      LOST,
    ],
  },
] as const satisfies readonly IndustryPreset[]

export type IndustryKey = (typeof INDUSTRY_PRESETS)[number]["key"]
export const DEFAULT_INDUSTRY: IndustryKey = "general"

export function getIndustryPreset(key: string | null | undefined): IndustryPreset {
  return INDUSTRY_PRESETS.find((preset) => preset.key === key) ?? INDUSTRY_PRESETS[0]
}

export function isIndustryKey(value: unknown): value is IndustryKey {
  return typeof value === "string" && INDUSTRY_PRESETS.some((preset) => preset.key === value)
}

// ---------------------------------------------------------------------------
// Lokalizatsiya sozlamalari
// ---------------------------------------------------------------------------

export const SUPPORTED_LOCALES = ["uz", "ru", "en", "tr"] as const
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number]

export const SUPPORTED_CURRENCIES = [
  "USD",
  "EUR",
  "UZS",
  "RUB",
  "KZT",
  "KGS",
  "TJS",
  "TRY",
  "AED",
  "GBP",
  "CNY",
] as const
export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number]

export const DEFAULT_WORKSPACE_LOCALIZATION = {
  defaultCurrency: "USD" as SupportedCurrency,
  timezone: "UTC",
  locale: "uz" as SupportedLocale,
}

export function isSupportedLocale(value: unknown): value is SupportedLocale {
  return typeof value === "string" && (SUPPORTED_LOCALES as readonly string[]).includes(value)
}

export function isSupportedCurrency(value: unknown): value is SupportedCurrency {
  return typeof value === "string" && (SUPPORTED_CURRENCIES as readonly string[]).includes(value)
}

export function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > 64) return false
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value })
    return true
  } catch {
    return false
  }
}

export interface WorkspaceSettingsDto {
  industry: string
  enabledModules: WorkspaceModuleKey[]
  defaultCurrency: string
  timezone: string
  locale: string
  country: string | null
}
