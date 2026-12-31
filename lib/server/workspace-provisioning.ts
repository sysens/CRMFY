import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { isCountryCode } from "@/lib/shared/countries"
import {
  DEFAULT_WORKSPACE_LOCALIZATION,
  getIndustryPreset,
  isSupportedCurrency,
  isSupportedLocale,
  isValidTimeZone,
  type IndustryPreset,
} from "@/lib/shared/workspace-modules"

export interface WorkspaceProvisioningInput {
  industry?: string | null
  defaultCurrency?: string | null
  timezone?: string | null
  locale?: string | null
  country?: string | null
}

/** Ro'yxatdan o'tish formasi mamlakatni so'ramaydi; usiz "90 777 11 22" kabi mahalliy raqam "+907771122" bo'lib saqlanadi */
const TIME_ZONE_COUNTRY: Readonly<Record<string, string>> = {
  "Asia/Tashkent": "UZ",
  "Asia/Samarkand": "UZ",
  "Europe/Istanbul": "TR",
  "Asia/Istanbul": "TR",
  "Europe/Moscow": "RU",
  "Asia/Almaty": "KZ",
  "Asia/Bishkek": "KG",
  "Asia/Dushanbe": "TJ",
  "Asia/Dubai": "AE",
  "Europe/London": "GB",
}

/**
 * Yangi workspace uchun sanoat presetidan kelib chiqqan sozlamalar.
 * Noto'g'ri qiymatlar jimgina default'ga tushiriladi (ro'yxatdan o'tish yiqilmasligi uchun).
 */
export function buildWorkspaceSettingsData(input: WorkspaceProvisioningInput = {}) {
  const preset = getIndustryPreset(input.industry)
  const country = input.country?.trim().toUpperCase()
  const timeZoneCountry = input.timezone ? TIME_ZONE_COUNTRY[input.timezone] : undefined

  return {
    industry: preset.key,
    enabledModules: [...preset.modules],
    defaultCurrency: isSupportedCurrency(input.defaultCurrency)
      ? input.defaultCurrency
      : DEFAULT_WORKSPACE_LOCALIZATION.defaultCurrency,
    timezone: isValidTimeZone(input.timezone) ? input.timezone : DEFAULT_WORKSPACE_LOCALIZATION.timezone,
    locale: isSupportedLocale(input.locale) ? input.locale : DEFAULT_WORKSPACE_LOCALIZATION.locale,
    country: country && isCountryCode(country) ? country : (timeZoneCountry ?? null),
  }
}

export function buildIndustryStages(preset: IndustryPreset) {
  return preset.stages.map((stage, index) => ({
    name: stage.name,
    color: stage.color,
    order: index + 1,
    stageType: stage.stageType ?? "normal",
  }))
}

/**
 * Workspace'da hali voronka bo'lmasa — sanoat presetidagi voronkani yaratadi.
 * Idempotent: voronka mavjud bo'lsa hech narsa qilmaydi.
 */
export async function ensureIndustryDefaultPipeline(
  db: TransactionClient,
  workspaceId: string,
  industry: string | null | undefined
) {
  const existing = await db.pipeline.count({ where: { workspaceId, deletedAt: null } })
  if (existing > 0) return null

  const preset = getIndustryPreset(industry)
  return db.pipeline.create({
    data: {
      workspaceId,
      name: preset.pipelineName,
      stages: {
        create: buildIndustryStages(preset),
      },
    },
    select: { id: true },
  })
}
