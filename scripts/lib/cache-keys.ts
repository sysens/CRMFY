/**
 * Bazadan qayta quriladigan kesh kalitlari. Shu Redis'da navbatlar (`queue:`, `dlq:`), sessiyalar
 * (`session:`, `refresh:`), qulflar va limitlar ham turadi — ular bu ro'yxatga kirmaydi.
 */
const CACHE_KEY_PREFIXES = [
  "cache:",
  "swr:",
  "qc:",
  "ct:",
  "pipelines:",
  "workspace:",
  "user:",
  "userprefs:",
  "usersettings:",
  "contact:",
  "deal:",
  "kanban:",
  "dashboard:",
  "analytics:",
] as const

export function isCacheKey(key: string): boolean {
  return CACHE_KEY_PREFIXES.some((prefix) => key.startsWith(prefix))
}
