const PUBLIC_PAGE_PATTERN =
  /^\/($|(login|register|forgot-password|reset-password|setup-password|privacy-policy|terms-of-service|webforms)(\/|$))/

let redirecting = false

/**
 * 401 javobidan keyin foydalanuvchini bir marta login sahifasiga qaytaradi.
 * Avval sessiya tekshiriladi: 401 boshqa sababdan kelgan bo'lsa, login ↔ sahifa aylanib qolmasin.
 */
export async function redirectIfSessionExpired(): Promise<void> {
  if (typeof window === "undefined" || redirecting) return
  const { pathname, search } = window.location
  if (PUBLIC_PAGE_PATTERN.test(pathname)) return

  redirecting = true
  const session = (await fetch("/api/auth/session", { credentials: "include", cache: "no-store" })
    .then((res) => (res.ok ? res.json() : null))
    .catch(() => null)) as { authenticated?: boolean } | null

  if (session?.authenticated === false) {
    window.location.assign(`/login?expired=1&returnUrl=${encodeURIComponent(pathname + search)}`)
    return
  }
  redirecting = false
}
