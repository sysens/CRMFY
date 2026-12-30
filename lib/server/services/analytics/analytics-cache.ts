/**
 * Analitika natijalari uchun SWR kesh.
 *
 * Kalit tarkibi: tur + workspace + dashboard kesh versiyasi (har bir bitim
 * yozuvida oshadi) + foydalanuvchi scope'i (hammasi yoki userId) + parametrlar.
 * Shu sababli bitim o'zgarganda eski natijalar avtomatik ishlatilmay qoladi.
 *
 * Eslatma: `tags` uzatilmaydi — tag to'plamlari cheksiz o'sib ketadi.
 * Kesh JSON orqali saqlanadi: natijada Date/BigInt bo'lmasligi kerak.
 */

import { getDashboardCacheVersion, withSWRCache } from "@/lib/server/cache"

const ANALYTICS_CACHE_SCHEMA = "v1"

export const ANALYTICS_CACHE_TTL = {
  /** Shu vaqt ichida natija to'g'ridan-to'g'ri qaytariladi (sekund). */
  freshTtl: 60,
  /**
   * freshTtl bilan teng: eskirgan natija qaytarilmaydi. Xabar, qo'ng'iroq va inbox lidlari kesh
   * versiyasini oshirmaydi, shuning uchun "Yangilash" aks holda 10 daqiqagacha eski sonlarni ko'rsatardi.
   */
  staleTtl: 60,
} as const

type CacheParam = string | number | boolean | null | undefined

export function analyticsOwnerScopeKey(ownerId: string | undefined): string {
  return ownerId ? `own-${ownerId}` : "all"
}

export function buildAnalyticsCacheKey(input: {
  kind: string
  workspaceId: string
  version: number
  scopeKey: string
  params: CacheParam[]
}): string {
  const params = input.params
    .map((param) => encodeURIComponent(param === null || param === undefined ? "-" : String(param)))
    .join(":")
  return `analytics:${input.kind}:${ANALYTICS_CACHE_SCHEMA}:${input.workspaceId}:${input.version}:${input.scopeKey}:${params}`
}

export async function withAnalyticsCache<T>(
  input: {
    kind: string
    workspaceId: string
    scopeKey: string
    params: CacheParam[]
  },
  query: () => Promise<T>
): Promise<T> {
  const version = await getDashboardCacheVersion(input.workspaceId)
  const key = buildAnalyticsCacheKey({ ...input, version })
  return withSWRCache(key, { freshTtl: ANALYTICS_CACHE_TTL.freshTtl, staleTtl: ANALYTICS_CACHE_TTL.staleTtl }, query)
}
