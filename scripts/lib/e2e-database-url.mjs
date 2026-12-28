const FALLBACK_URL = "postgresql://postgres:postgres@127.0.0.1:5432/postgres?schema=public"
const E2E_DATABASE_SUFFIX = "_e2e"

/**
 * E2E testlar uchun alohida baza manzilini quradi: `crmfy` -> `crmfy_e2e`.
 *
 * Shu bazaning ichidagi alohida `e2e` sxemasi ishlamaydi: migratsiyalar enum va
 * constraint borligini butun baza bo'yicha tekshiradi (pg_type, pg_constraint) va
 * ulardan biri `"public"` sxemasiga qattiq bog'langan.
 *
 * @param {string | undefined} [baseUrl]
 * @returns {string}
 */
export function buildE2EDatabaseUrl(baseUrl) {
  const resolved = new URL(baseUrl || FALLBACK_URL)
  const databaseName = resolved.pathname.replace(/^\//, "") || "postgres"
  if (!databaseName.endsWith(E2E_DATABASE_SUFFIX)) {
    resolved.pathname = `/${databaseName}${E2E_DATABASE_SUFFIX}`
  }
  resolved.searchParams.set("schema", "public")
  return resolved.toString()
}
